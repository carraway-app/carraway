import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as dbSchema from "@carraway/db";
import { kpiZeitraumAus } from "@carraway/rechenkern";
import { DateiSpeicher } from "../berichte/speicher";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { portfolioVonApi } from "../portfolio-vertrag";
import { grundbestand, ID } from "./hilfen-instrumente";
import { json, leeren, oeffneTestdb } from "./hilfen";

interface Beispieldaten {
  stichtag: string;
  periodeBeginn: string;
  periodeEnde: string;
  richtlinie: { criteria: { key: string }[] };
  kennzahlauswahl: string[];
  faelle: {
    unternehmen: string;
    referenzquelle: string;
    referenzwert: string;
    begruendung: string;
    runden?: { datum: string; preisJeAnteil: string }[];
    abschlaege: (number | null)[];
    vorschlag: string;
    kennzahlen: Record<string, string | string[]>;
  }[];
}

const { db, pool } = oeffneTestdb();
const erfassung = person("beispiel-erfassung");
const freigabe = person("beispiel-freigabe");
const beispiel = new URL("../../../../docs/beispiele/", import.meta.url);
let verzeichnis = "";
let angelegteDefinitionen: string[] = [];
let app: ReturnType<typeof erstelleTestApp>;

beforeAll(async () => {
  verzeichnis = await mkdtemp(join(tmpdir(), "carraway-bewertungsablauf-"));
  app = erstelleTestApp(db, { speicher: new DateiSpeicher(verzeichnis) });
  await grundbestand(db);
  const [rolle] = await db.insert(dbSchema.rechterolle).values({
    name: "Bewertungstest", bereiche: ["portfolio", "kennzahlen", "dokumente", "meldewesen", "kontakte", "berichte"],
  }).returning();
  const [gruppe] = await db.insert(dbSchema.nutzergruppe).values({ name: "Bewertungstest", stufe: "freigeber", fondsBeschraenkt: true }).returning();
  await db.insert(dbSchema.nutzergruppeRolle).values({ gruppeId: gruppe!.id, rolleId: rolle!.id });
  await db.insert(dbSchema.nutzergruppeFonds).values({ gruppeId: gruppe!.id, fondsId: ID.fonds });
  for (const konto of [erfassung, freigabe]) {
    const benutzerId = await legePersonAn(db, konto);
    await db.insert(dbSchema.nutzergruppeMitglied).values({ gruppeId: gruppe!.id, benutzerId });
  }
});
afterAll(async () => {
  await leeren(db);
  if (angelegteDefinitionen.length) await db.delete(dbSchema.kennzahlDefinition).where(inArray(dbSchema.kennzahlDefinition.id, angelegteDefinitionen));
  await pool.end();
  await rm(verzeichnis, { recursive: true, force: true });
});

const senden = async (methode: "POST" | "PUT", pfad: string, koerper?: unknown, als?: Testperson | null) =>
  app.request(pfad, {
    method: methode,
    ...(als !== undefined ? { als } : {}),
    ...((koerper !== undefined) ? { headers: { "content-type": "application/json" }, body: JSON.stringify(koerper) } : {}),
  });

async function leseAntwort(antwort: Response, status: number) {
  expect(antwort.status, await antwort.clone().text()).toBe(status);
  return json(antwort);
}

it("prüft die drei Bewertungsfälle mit Abfragelink, getrennten Freigaben und einem XLSX-Export", async () => {
  const d = JSON.parse(await readFile(new URL("bewertung-faelle.json", beispiel), "utf8")) as Beispieldaten;
  const definition: unknown = JSON.parse(await readFile(new URL("bewertung-export.json", beispiel), "utf8"));
  const zeitraum = { periodeBeginn: d.periodeBeginn, periodeEnde: d.periodeEnde };
  const eingefuegt = await db.insert(dbSchema.kennzahlDefinition).values([
    { schluessel: "mrr", bezeichnungDe: "Monatlich wiederkehrender Umsatz", bezeichnungEn: "Monthly recurring revenue", einheit: "EUR", typ: "betrag", kategorie: "finanzen", periodizitaet: "monat", aggregation: "stand", gueltigAb: "2026-01-01" },
    { schluessel: "geschaeftsentwicklung", bezeichnungDe: "Geschäftsentwicklung", bezeichnungEn: "Business update", einheit: "", typ: "text", kategorie: "betrieb", periodizitaet: "quartal", aggregation: "stand", gueltigAb: "2026-01-01" },
  ]).onConflictDoNothing().returning({ id: dbSchema.kennzahlDefinition.id });
  angelegteDefinitionen = eingefuegt.map(({ id }) => id);
  await db.insert(dbSchema.fondsKennzahl).values(d.kennzahlauswahl.map((schluessel) => ({ fondsId: ID.fonds, schluessel })));
  await db.insert(dbSchema.berichtFreigabestufen).values({ fondsId: ID.fonds, stufen: ["Vier-Augen-Freigabe"], geaendertVon: "system" });

  const { version } = await leseAntwort(await senden("POST", "/api/v1/valuation-policies", d.richtlinie), 201);
  const ids = [ID.eigen, ID.darlehen, ID.wandel];
  const orgIds = [ID.orgA, ID.orgB, ID.orgC];
  for (const [i, fall] of d.faelle.entries()) {
    const id = ids[i]!;
    const orgId = orgIds[i]!;
    await db.update(dbSchema.organisation).set({ name: fall.unternehmen }).where(eq(dbSchema.organisation.id, orgId));
    let round: { id: string; policyVersion: number; qualified: boolean; checks: boolean[] } | undefined;
    if (fall.runden) {
      const runden = await db.insert(dbSchema.finanzierungsrunde).values(fall.runden.map((r, i) => ({
        organisationId: orgId, bezeichnung: `Beispielrunde ${i + 1}`, datum: r.datum, preisJeAnteil: r.preisJeAnteil,
        preMoney: "100000.00", postMoney: "150000.00", anteileGesamtNach: "10000",
      }))).returning();
      round = { id: runden[1]!.id, policyVersion: version, qualified: true, checks: [true, true] };
    }
    const referenzPfad = `/api/v1/investments/${id}/valuation-references`;
    const alt = round ? await leseAntwort(await senden("POST", referenzPfad, {
      asOfDate: "2026-03-31", value: "120000.00", source: "entry", justification: "Erster Ansatz",
    }, erfassung), 201) : null;
    const { id: referenceId } = await leseAntwort(await senden("POST", referenzPfad, {
      asOfDate: d.stichtag, value: fall.referenzwert, source: fall.referenzquelle, justification: fall.begruendung, ...(round ? { round } : {}),
    }, erfassung), 201);
    if (round) expect(await json(await app.requestEnglisch(referenzPfad, { als: erfassung }))).toMatchObject([{ round: { lowerPrice: true, qualified: true } }, { round: null }]);

    if (i === 0) {
      const faelligAm = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
      const { abfrage, link } = await leseAntwort(await senden("POST", `/beteiligungen/${id}/kennzahlen/abfragen`, { ...zeitraum, faelligAm, schluessel: ["umsatz"] }, erfassung), 201);
      const oeffentlich = `/extern/abfragen/${link.token}`;
      expect((await app.request(oeffentlich, { als: null })).status).toBe(200);
      await leseAntwort(await senden("PUT", oeffentlich, { werte: [{ schluessel: "umsatz", wert: fall.kennzahlen.umsatz }] }, null), 200);
      await leseAntwort(await senden("POST", `${oeffentlich}/einreichen`, {}, null), 200);
      await leseAntwort(await senden("POST", `/kennzahlen/abfragen/${abfrage.id}/bestaetigen`, undefined, freigabe), 200);
    }

    for (const [schluessel, wert] of Object.entries(fall.kennzahlen)) {
      if (i === 0 && schluessel === "umsatz") continue;
      const perioden = Array.isArray(wert) ? ["2026-07", "2026-08", "2026-09"] : ["liquiditaet", "mrr"].includes(schluessel) ? ["2026-09"] : ["2026-Q3"];
      for (const [index, periode] of perioden.entries()) {
        const z = kpiZeitraumAus(periode)!;
        const { id: wertId } = await leseAntwort(await senden("POST", `/beteiligungen/${id}/kennzahlen/werte`, {
          schluessel, periodeBeginn: z.beginn, periodeEnde: z.ende, szenario: "ist", wert: Array.isArray(wert) ? wert[index] : wert,
        }, erfassung), 201);
        await leseAntwort(await senden("POST", `/kennzahlen/werte/${wertId}/bestaetigen`, undefined, freigabe), 200);
      }
    }

    const bogenPfad = `/api/v1/investments/${id}/valuation-sheets`;
    const eingabe = {
      asOfDate: d.stichtag, policyVersion: version, referenceId, justification: fall.begruendung,
      answers: d.richtlinie.criteria.map(({ key }, j) => ({ key, level: fall.abschlaege[j], answer: fall.begruendung, evidence: "", notes: "" })),
    };
    if (alt) {
      const antwort = await senden("POST", bogenPfad, { ...eingabe, referenceId: alt.id }, erfassung);
      expect((await leseAntwort(antwort, 409)).error.code).toBe("valuation_reference_stale");
    }
    if (i === 2) {
      const antwort = await senden("POST", bogenPfad, { ...eingabe, justification: "" }, erfassung);
      expect((await leseAntwort(antwort, 400)).error.code).toBe("valuation_incomplete_justification");
    }
    const entwurf = await leseAntwort(await senden("POST", bogenPfad, eingabe, erfassung), 201);
    expect(entwurf.valuationSheet).toMatchObject({ proposedValue: fall.vorschlag, missing: i === 2 ? ["cash_position", "criterion:liquidity"] : [] });
    expect((await senden("POST", `/api/v1/valuations/${entwurf.id}/approve`, undefined, erfassung)).status).toBe(409);
    expect((await senden("POST", `/api/v1/valuations/${entwurf.id}/approve`, undefined, freigabe)).status).toBe(200);
  }

  const exportSchluessel = "test_beispiel_portfoliobewertung";
  await leseAntwort(await senden("POST", "/reporting-definitions", {
    schluessel: exportSchluessel, bezeichnungDe: "Portfoliobewertung", bezeichnungEn: "Portfolio valuation",
    herausgeber: "Beispiel", rhythmus: "quartal", format: "xlsx", gueltigAb: "2026-01-01", definition,
  }), 201);
  await leseAntwort(await senden("PUT", `/funds/${ID.fonds}/reporting-definitions/${exportSchluessel}`, { aktiv: true }), 200);
  const lauf = await leseAntwort(await senden("POST", "/reporting-runs", { fondsId: ID.fonds, definition: exportSchluessel, jahr: 2026, nummer: 3 }, erfassung), 201);
  await leseAntwort(await senden("POST", `/reporting-runs/${lauf.id}/stage`, { stufe: "Vier-Augen-Freigabe", ergebnis: "ok" }, freigabe), 200);
  const exportDatei = await app.request(`/reporting-runs/${lauf.id}/file`, { als: erfassung });
  expect(exportDatei.status).toBe(200);
  const xlsx = new ExcelJS.Workbook();
  await xlsx.xlsx.load(Buffer.from(await exportDatei.arrayBuffer()) as unknown as ExcelJS.Buffer);
  const ausgabe = new Map<string, ExcelJS.CellValue[]>();
  xlsx.getWorksheet("Meldung")!.eachRow((zeile) => {
    ausgabe.set(zeile.getCell(1).text, [zeile.getCell(2).value, zeile.getCell(5).value, zeile.getCell(13).value]);
  });
  for (const f of d.faelle) {
    expect(ausgabe.get(f.unternehmen)).toEqual([Number(f.vorschlag), Number(f.referenzwert), f.kennzahlen.geschaeftsentwicklung]);
  }
  await leseAntwort(await senden("PUT", `/funds/${ID.fonds}/reporting-definitions/bewertungstabelle`, { aktiv: true }), 200);
  const anlegen = () => senden("POST", "/reporting-runs", { fondsId: ID.fonds, definition: "bewertungstabelle", stichtag: d.stichtag, reuseUnchanged: true }, erfassung);
  const intern = await leseAntwort(await anlegen(), 201);
  expect(intern).toMatchObject({ freigabestufen: [], interneDateiFertig: true, befunde: [] });
  expect(await leseAntwort(await anlegen(), 201)).toMatchObject({ id: intern.id });
  const arbeitsraum = portfolioVonApi(await leseAntwort(await app.requestApi(`/funds/${ID.fonds}/valuation-workspace?asOfDate=${d.stichtag}`, { als: erfassung }), 200));
  expect(arbeitsraum.zeilen.some((z: { meldelaufId: string | null }) => z.meldelaufId === intern.id)).toBe(false);
  expect(arbeitsraum.zeilen.some((z: { meldelaufId: string | null }) => z.meldelaufId === lauf.id)).toBe(true);
  const datei = await app.request(`/reporting-runs/${intern.id}/file`, { als: erfassung });
  expect(datei.status).toBe(200);
  expect(datei.headers.get("content-disposition")).not.toContain("-entwurf");
  const tabelle = new ExcelJS.Workbook();
  await tabelle.xlsx.load(Buffer.from(await datei.arrayBuffer()) as unknown as ExcelJS.Buffer);
  expect(tabelle.getWorksheet("Meldung")!.getSheetValues().flat()).toContain("Sonstige");
  expect(tabelle.getWorksheet("Meldung")!.getSheetValues().flat()).toContain(d.faelle[0]!.kennzahlen.geschaeftsentwicklung);

  await leseAntwort(await senden("POST", `/api/v1/investments/${ID.eigen}/valuations`, {
    asOf: d.stichtag, value: "5000", method: "acquisition_cost",
  }, erfassung), 201);
  const mitEntwurf = await leseAntwort(await anlegen(), 201);
  expect(mitEntwurf).toMatchObject({ interneDateiFertig: false, befunde: [expect.objectContaining({ code: "BEWERTUNG_ENTWURF" })] });
  const entwurfsdatei = await app.request(`/reporting-runs/${mitEntwurf.id}/file`, { als: erfassung });
  expect(entwurfsdatei.status).toBe(200);
  expect(entwurfsdatei.headers.get("content-disposition")).toContain("-entwurf");

});

it("übernimmt den niedrigeren Anteilspreis nur nach Maßgabe der Richtlinienversion", async () => {
  const d = JSON.parse(await readFile(new URL("bewertung-faelle.json", beispiel), "utf8")) as Beispieldaten;
  const { version } = await leseAntwort(await senden("POST", "/api/v1/valuation-policies", {
    ...d.richtlinie, allowLowerPriceReference: true,
  }), 201);
  const [erste, zweite] = await db.insert(dbSchema.finanzierungsrunde).values([
    { datum: "2027-01-15", preisJeAnteil: "10" }, { datum: "2027-04-15", preisJeAnteil: "7.125" },
  ].map((r) => ({ ...r, organisationId: ID.orgA, bezeichnung: "Beispielrunde", preMoney: "9000", postMoney: "10000", anteileGesamtNach: "1000" }))).returning();
  await db.insert(dbSchema.rundenposition).values({ rundeId: erste!.id, fondsId: ID.fonds, betrag: "300", anteile: "30", rolle: "lead" });
  const basis = `/api/v1/investments/${ID.eigen}`;
  const referenzPfad = `${basis}/valuation-references`;
  await leseAntwort(await senden("POST", referenzPfad, {
    asOfDate: "2027-03-31", source: "financingRound", justification: "Erster Ansatz",
    round: { id: erste!.id, policyVersion: version, qualified: true, checks: [true, true] },
  }, erfassung), 201);
  const vorschau = await leseAntwort(await app.requestEnglisch(
    `${basis}/valuation-reference-preview?asOfDate=2027-06-30&roundId=${zweite!.id}&policyVersion=${version}`, { als: erfassung },
  ), 200);
  expect(vorschau).toMatchObject({ eligibleWithoutQualification: true, calculation: { shares: "30", proposedValue: "213.75" } });
  await leseAntwort(await senden("POST", referenzPfad, {
    asOfDate: "2027-06-30", source: "financingRound", justification: "Niedrigerer Anteilspreis",
    round: { id: zweite!.id, policyVersion: version, qualified: false, checks: [false, true] },
  }, erfassung), 201);
  const referenzen = await json(await app.requestEnglisch(referenzPfad, { als: erfassung }));
  expect(referenzen.slice(0, 2)).toMatchObject([
    { value: "213.75", round: { eligible: true, qualified: false, lowerThanReference: true } },
    { value: "300.00" },
  ]);
});

/** Rückmeldung aus dem Bewertungstest: Ausgangswert aus Einstieg oder manuell, danach eine nicht qualifizierte Runde mit niedrigerem Preis. */
it("vergleicht ohne Rundenpreis des Ausgangswerts mit der Vorrunde, damit die Ausnahme der Richtlinie greift", async () => {
  const d = JSON.parse(await readFile(new URL("bewertung-faelle.json", beispiel), "utf8")) as Beispieldaten;
  const { version } = await leseAntwort(await senden("POST", "/api/v1/valuation-policies", { ...d.richtlinie, allowLowerPriceReference: true }), 201);
  const { version: ohneOption } = await leseAntwort(await senden("POST", "/api/v1/valuation-policies", { ...d.richtlinie, allowLowerPriceReference: false }), 201);
  const [erste, zweite] = await db.insert(dbSchema.finanzierungsrunde).values([
    { datum: "2027-02-15", preisJeAnteil: "12", bezeichnung: "Runde 1" }, { datum: "2027-05-15", preisJeAnteil: "8", bezeichnung: "Runde 2" },
  ].map((r) => ({ ...r, organisationId: ID.orgC, preMoney: "9000", postMoney: "10000", anteileGesamtNach: "1000" }))).returning();
  await db.insert(dbSchema.rundenposition).values({ rundeId: erste!.id, fondsId: ID.fonds, betrag: "1200", anteile: "100", rolle: "lead" });
  const basis = `/api/v1/investments/${ID.wandel}`;
  const referenzPfad = `${basis}/valuation-references`;
  await leseAntwort(await senden("POST", referenzPfad, { asOfDate: "2027-03-01", source: "entry", value: "1200.00", justification: "Einstieg" }, erfassung), 201);
  const vorschau = (richtlinie: number) => app.requestEnglisch(
    `${basis}/valuation-reference-preview?asOfDate=2027-06-30&roundId=${zweite!.id}&policyVersion=${richtlinie}`, { als: erfassung },
  );
  expect(await leseAntwort(await vorschau(version), 200)).toMatchObject({
    lowerPrice: true, lowerThanReference: true, eligibleWithoutQualification: true,
    referenceSharePrice: "12.0000", comparisonSource: "previousRound",
    round: { name: "Runde 2", date: "2027-05-15" }, previousRound: { name: "Runde 1", date: "2027-02-15" },
    reference: { asOfDate: "2027-03-01", source: "entry", value: "1200.00" }, sharesAsOf: "2027-06-30",
  });
  // Ohne die Option bleibt es bei der Prüfung; der Vergleich steht trotzdem fest.
  expect(await leseAntwort(await vorschau(ohneOption), 200)).toMatchObject({ lowerThanReference: true, eligibleWithoutQualification: false });
  await leseAntwort(await senden("POST", referenzPfad, {
    asOfDate: "2027-06-30", source: "financingRound", justification: "Niedrigerer Anteilspreis",
    round: { id: zweite!.id, policyVersion: version, qualified: false, checks: [false, true] },
  }, erfassung), 201);
  const [neueste] = await json(await app.requestEnglisch(referenzPfad, { als: erfassung }));
  expect(neueste).toMatchObject({ value: "800.00", round: { eligible: true, qualified: false, lowerThanReference: true, comparisonSharePrice: "12.0000", comparisonSource: "previousRound" } });
});

/** Issue #686: eine nicht qualifizierte Runde bewusst als Ausgangswert übernehmen, als markierte Ausnahme mit Begründung und Vier-Augen-Prinzip. */
it("übernimmt eine nicht qualifizierte Runde nur als markierte Ausnahme; wer sie setzt, gibt die Bewertung darauf nicht frei", async () => {
  const d = JSON.parse(await readFile(new URL("bewertung-faelle.json", beispiel), "utf8")) as Beispieldaten;
  const { version } = await leseAntwort(await senden("POST", "/api/v1/valuation-policies", { ...d.richtlinie, allowLowerPriceReference: false }), 201);
  const [erste, zweite] = await db.insert(dbSchema.finanzierungsrunde).values([
    { datum: "2027-07-01", preisJeAnteil: "10", bezeichnung: "Runde A" }, { datum: "2027-08-15", preisJeAnteil: "6", bezeichnung: "Runde B" },
  ].map((r) => ({ ...r, organisationId: ID.orgB, preMoney: "9000", postMoney: "10000", anteileGesamtNach: "1000" }))).returning();
  await db.insert(dbSchema.rundenposition).values({ rundeId: erste!.id, fondsId: ID.fonds, betrag: "500", anteile: "50", rolle: "lead" });
  const basis = `/api/v1/investments/${ID.darlehen}`;
  const referenzPfad = `${basis}/valuation-references`;
  await leseAntwort(await senden("POST", referenzPfad, { asOfDate: "2027-07-01", source: "entry", value: "500.00", justification: "Einstieg" }, erfassung), 201);
  const runde = { id: zweite!.id, policyVersion: version, qualified: false, checks: [false, true] };
  // Ohne Ausnahme bleibt es bei der Prüfung (Entscheidung 541).
  await leseAntwort(await senden("POST", referenzPfad, { asOfDate: "2027-09-30", source: "financingRound", justification: "Nur Prüfung", round: runde }, erfassung), 201);
  expect((await json(await app.requestEnglisch(referenzPfad, { als: erfassung })))[0]).toMatchObject({ value: null, round: { eligible: false } });
  // Eine qualifizierte Runde braucht keine Ausnahme.
  const unnoetig = await senden("POST", referenzPfad, { asOfDate: "2027-09-30", source: "financingRound", justification: "x", round: { ...runde, qualified: true, checks: [true, true], exception: true } }, erfassung);
  expect((await leseAntwort(unnoetig, 400)).error.code).toBe("valuation_round_exception_not_needed");
  await leseAntwort(await senden("POST", referenzPfad, {
    asOfDate: "2027-09-30", source: "financingRound", justification: "Runde B bildet den Wert trotz fehlender Prüfpunkte am besten ab", round: { ...runde, exception: true },
  }, erfassung), 201);
  const [ausnahme] = await json(await app.requestEnglisch(referenzPfad, { als: erfassung }));
  expect(ausnahme).toMatchObject({ value: "300.00", justification: "Runde B bildet den Wert trotz fehlender Prüfpunkte am besten ab", round: { exception: true, eligible: false, qualified: false } });
  const protokoll = await db.select().from(dbSchema.aenderung).where(eq(dbSchema.aenderung.datensatzId, ausnahme.id));
  expect(protokoll.map((z) => z.aktion).sort()).toEqual(["anlegen", "ausnahme"]);

  // Der Bogen übernimmt die Kennzeichnung; die Person der Ausnahme darf nicht freigeben, auch wenn eine andere den Bogen erfasst hat.
  const dritte = person("beispiel-dritte");
  const benutzerId = await legePersonAn(db, dritte);
  const [gruppe] = await db.select().from(dbSchema.nutzergruppe).where(eq(dbSchema.nutzergruppe.name, "Bewertungstest"));
  await db.insert(dbSchema.nutzergruppeMitglied).values({ gruppeId: gruppe!.id, benutzerId });
  const entwurf = await leseAntwort(await senden("POST", `${basis}/valuation-sheets`, {
    asOfDate: "2027-09-30", policyVersion: version, referenceId: ausnahme.id, justification: "Bogen zur Ausnahme",
    answers: d.richtlinie.criteria.map(({ key }) => ({ key, level: 0, answer: "unverändert", evidence: "", notes: "" })),
  }, freigabe), 201);
  expect(entwurf.valuationSheet).toMatchObject({ referenceValue: "300.00", referenceException: true, referenceExceptionJustification: "Runde B bildet den Wert trotz fehlender Prüfpunkte am besten ab" });
  const verweigert = await senden("POST", `/api/v1/valuations/${entwurf.id}/approve`, undefined, erfassung);
  expect((await leseAntwort(verweigert, 409)).error.code).toBe("four_eyes_violated");
  expect((await senden("POST", `/api/v1/valuations/${entwurf.id}/approve`, undefined, dritte)).status).toBe(200);
  // Die Bewertungstabelle nennt die Ausnahme in der Begründung.
  const lauf = await leseAntwort(await senden("POST", "/reporting-runs", { fondsId: ID.fonds, definition: "bewertungstabelle", stichtag: "2027-09-30" }, erfassung), 201);
  const datei = await app.request(`/reporting-runs/${lauf.id}/file`, { als: erfassung });
  const tabelle = new ExcelJS.Workbook();
  await tabelle.xlsx.load(Buffer.from(await datei.arrayBuffer()) as unknown as ExcelJS.Buffer);
  expect(tabelle.getWorksheet("Meldung")!.getSheetValues().flat()).toContain(
    "Bogen zur Ausnahme · Ausgangswert als Ausnahme aus einer nicht qualifizierten Runde: Runde B bildet den Wert trotz fehlender Prüfpunkte am besten ab");
});
