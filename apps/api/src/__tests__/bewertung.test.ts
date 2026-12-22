import { portfolioVonApi } from "../portfolio-vertrag";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { verarbeiteNeuberechnung } from "../jobs";
import { erstelleTestApp, idVon, person } from "./hilfen-auth";
import { leeren, oeffneTestdb } from "./hilfen";
import { aufrufe, auftraege, grundbestand, ID, json, leereAuftraege, protokollZeilen } from "./hilfen-instrumente";

const { db, pool } = oeffneTestdb();
const app = erstelleTestApp(db);
const { get, post, patch, put } = aufrufe(app);
const benutzer = (kuerzel: string) => idVon(db, person(kuerzel));

/** Akteur `""` sendet keinen Header (Akteur `system`). */
const neu = (beteiligung: string, koerper: object, akteur = "ersteller") => post(`/beteiligungen/${beteiligung}/bewertungen`, koerper, akteur);
const frei = (id: string, akteur = "pruefer") => post(`/bewertungen/${id}/freigeben`, undefined, akteur);
/** Live gerechnet (mit Wissensstand), damit kein gespeicherter Snapshot dazwischenkommt. */
const portfoliowert = async (stichtag: string, stand = new Date(Date.now() + 5000).toISOString()) =>
  (await json(await get(`/fonds/${ID.fonds}/uebersicht?stichtag=${stichtag}&stand=${encodeURIComponent(stand)}`))).portfoliowert as string;

beforeEach(async () => {
  await grundbestand(db);
  await db.insert(s.fondsBewegung).values({ fondsId: ID.fonds, art: "abruf", valuta: "2025-01-15", betrag: "100000.00" });
  await leereAuftraege(db);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

const q1 = { stichtag: "2025-03-31", wert: "120000.00", methode: "letzte_runde", begruendung: "Runde im Quartal" };

describe("Bewertung mit Freigabe", () => {
  it("nennt je Entwurf den bisherigen Wert: am selben Stichtag den ersetzten, sonst den letzten freigegebenen davor", async () => {
    const erster = (await json(await neu(ID.eigen, q1))).bewertung;
    const liste = async () => (await json(await get(`/api/v1/investments/${ID.eigen}/valuations`))).data as { id: string; previousValuation: { value: string; asOfDate: string } | null }[];
    expect((await liste())[0]!.previousValuation).toBeNull();
    await frei(erster.id);
    const spaeter = (await json(await neu(ID.eigen, { ...q1, stichtag: "2025-06-30", wert: "150000.00" }))).bewertung;
    expect((await liste()).find((z) => z.id === spaeter.id)!.previousValuation).toMatchObject({ value: "120000.00" });
    const korrektur = (await json(await neu(ID.eigen, { ...q1, wert: "130000.00" }))).bewertung;
    expect((await liste()).find((z) => z.id === korrektur.id)!.previousValuation).toMatchObject({ value: "120000.00" });
  });

  it("ein Entwurf zählt nirgends, die Freigabe macht ihn wirksam", async () => {
    const antwort = await neu(ID.eigen, q1);
    expect(antwort.status).toBe(201);
    const d = await json(antwort);
    expect(d.bewertung).toMatchObject({ status: "entwurf", erstelltVon: await benutzer("ersteller"), freigegebenVon: null, wert: "120000.00" });
    expect(await portfoliowert("2025-03-31")).toBe("0.00");
    const detail = await json(await get(`/beteiligungen/${ID.eigen}?stichtag=2025-03-31`));
    expect(detail.bewertungsverlauf).toHaveLength(0);
    expect(detail.kennzahlen.bewertung.wert).toBe("0");

    await leereAuftraege(db);
    const freigabe = await frei(d.bewertung.id);
    expect(freigabe.status).toBe(200);
    expect(await json(freigabe)).toMatchObject({ status: "freigegeben", freigegebenVon: await benutzer("pruefer") });
    expect(await portfoliowert("2025-03-31")).toBe("120000.00");
    expect(await auftraege(db)).toBe(1);
    expect(await protokollZeilen(db, "bewertung", "freigeben")).toHaveLength(1);
  });

  it("verlangt zwei verschiedene Freigeber und setzt die Freigabe nach einer Änderung zurück", async () => {
    const einstellung = await patch(`/fonds/${ID.fonds}`, { bewertungsfreigaben: 2 }, "verwalter");
    expect(einstellung.status, await einstellung.clone().text()).toBe(200);
    const { bewertung: entwurf } = await json(await neu(ID.eigen, q1));
    expect(await json(await frei(entwurf.id))).toMatchObject({
      status: "entwurf", freigaben: [{ von: await benutzer("pruefer") }],
    });
    expect((await frei(entwurf.id)).status).toBe(409);
    expect(await portfoliowert(q1.stichtag)).toBe("0.00");
    const aenderung = await patch(`/bewertungen/${entwurf.id}`, { wert: "130000.00" }, "bearbeitung");
    expect(await json(aenderung)).toMatchObject({ status: "entwurf", freigaben: [] });
    expect((await frei(entwurf.id, "ersteller")).status).toBe(409);
    expect((await frei(entwurf.id, "bearbeitung")).status).toBe(409);
    expect(await json(await frei(entwurf.id))).toMatchObject({ status: "entwurf" });
    expect(await json(await frei(entwurf.id, "zweite-freigabe"))).toMatchObject({
      status: "freigegeben", freigaben: [{ von: await benutzer("pruefer") }, { von: await benutzer("zweite-freigabe") }],
    });
    expect(await portfoliowert(q1.stichtag)).toBe("130000.00");
  });

  it.each([1, 2])("berücksichtigt den ursprünglichen Urheber eines älteren Entwurfs bei %i Freigabe(n)", async (bewertungsfreigaben) => {
    const { bewertung: entwurf } = await json(await neu(ID.eigen, q1));
    expect((await patch(`/bewertungen/${entwurf.id}`, { wert: "110000.00" }, "bearbeitung")).status).toBe(200);
    await db.update(s.bewertung).set({ entwurfUrheber: [] }).where(eq(s.bewertung.id, entwurf.id));
    expect((await patch(`/fonds/${ID.fonds}`, { bewertungsfreigaben }, "verwalter")).status).toBe(200);
    expect((await frei(entwurf.id, "ersteller")).status).toBe(409);
  });

  it("lässt eine Runde offen, bis ihre Entwürfe beide Freigaben erhalten haben", async () => {
    const { bewertung: alt } = await json(await neu(ID.eigen, q1));
    await frei(alt.id);
    expect((await patch(`/fonds/${ID.fonds}`, { bewertungsfreigaben: 2 }, "verwalter")).status).toBe(200);
    const { runde, bewertungen } = await json(await post(`/fonds/${ID.fonds}/bewertungsrunden`, {
      stichtag: "2025-06-30", vorschlag: "fortschreiben",
    }, "ersteller"));
    const pfad = `/bewertungsrunden/${runde.id}/freigeben`;
    expect(await json(await post(pfad, undefined, "pruefer"))).toMatchObject({
      runde: { status: "entwurf" }, ausstehend: 1, freigegeben: 0,
    });
    expect(await json(await post(pfad, undefined, "pruefer"))).toMatchObject({ ausstehend: 1, freigegeben: 0 });
    expect(await json(await frei(bewertungen[0].id, "zweite-freigabe"))).toMatchObject({ status: "freigegeben" });
    expect(await json(await get(`/bewertungsrunden/${runde.id}`))).toMatchObject({ runde: { status: "freigegeben" } });
  });

  it("Vier-Augen: derselbe Akteur darf nicht freigeben, ohne Akteur ebenfalls nicht", async () => {
    const d = await json(await neu(ID.eigen, q1));
    const selbst = await frei(d.bewertung.id, "ersteller");
    expect(selbst.status).toBe(409);
    expect((await json(selbst)).error.code).toBe("four_eyes_violated");
    const ohne = await json(await neu(ID.darlehen, q1, ""));
    expect((await frei(ohne.bewertung.id, "")).status).toBe(409);
    expect(await portfoliowert("2025-03-31")).toBe("0.00");
  });

  it("Begründung ist bei allen Methoden außer Anschaffungskosten Pflicht", async () => {
    for (const methode of ["letzte_runde", "multiplikator", "dcf", "sonstige"]) {
      const a = await neu(ID.eigen, { stichtag: "2025-03-31", wert: "1.00", methode });
      expect(a.status).toBe(400);
      expect((await json(a)).error.fields[0]).toMatchObject({ field: "begruendung", code: "justification_required" });
    }
    expect((await neu(ID.eigen, { stichtag: "2025-03-31", wert: "1.00", methode: "dcf", begruendung: "   " })).status).toBe(400);
    expect((await neu(ID.eigen, { stichtag: "2025-03-31", wert: "50000.00", methode: "anschaffungskosten" })).status).toBe(201);
    expect((await neu(ID.eigen, { stichtag: "2025-03-31", wert: "-1.00", methode: "anschaffungskosten" })).status).toBe(400);
    expect((await neu("00000000-0000-4000-8000-0000000000ff", q1)).status).toBe(404);
  });

  it("je Stichtag höchstens ein offener Entwurf; ein Entwurf lässt sich verwerfen und danach neu anlegen", async () => {
    const d = await json(await neu(ID.eigen, q1));
    const doppelt = await neu(ID.eigen, q1);
    expect(doppelt.status).toBe(409);
    expect((await json(doppelt)).error.code).toBe("valuation_draft_exists");
    const verworfen = await post(`/bewertungen/${d.bewertung.id}/verwerfen`, undefined, "ersteller");
    expect(await json(verworfen)).toMatchObject({ status: "verworfen" });
    expect((await frei(d.bewertung.id)).status).toBe(409);
    expect((await neu(ID.eigen, q1)).status).toBe(201);
  });

  it("eine Korrektur ersetzt die freigegebene Bewertung, die Historie bleibt, freigegebene Zeilen sind unveränderlich", async () => {
    const erste = await json(await neu(ID.eigen, q1));
    await frei(erste.bewertung.id);
    const vorKorrektur = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 15));

    const korrektur = await json(await neu(ID.eigen, { ...q1, wert: "150000.00", begruendung: "Korrigierte Runde" }));
    expect(korrektur.ersetzt.id).toBe(erste.bewertung.id);
    // Bis zur Freigabe gilt die alte
    expect(await portfoliowert("2025-03-31")).toBe("120000.00");
    await frei(korrektur.bewertung.id);
    expect(await portfoliowert("2025-03-31")).toBe("150000.00");
    // Wissensstand vor der Korrektur: der alte Wert
    expect(await portfoliowert("2025-03-31", vorKorrektur)).toBe("120000.00");

    const zeilen = await db.select().from(s.bewertung).where(eq(s.bewertung.beteiligungId, ID.eigen));
    expect(zeilen).toHaveLength(2);
    const alt = zeilen.find((z) => z.id === erste.bewertung.id)!;
    const geltend = zeilen.find((z) => z.id === korrektur.bewertung.id)!;
    expect(alt).toMatchObject({ status: "ersetzt", wert: "120000.00" });
    expect(alt.ersetztAm).not.toBeNull();
    expect(geltend).toMatchObject({ status: "freigegeben", ersetztBewertungId: alt.id });

    const verlauf = await json(await get(`/beteiligungen/${ID.eigen}/bewertungen`));
    expect(verlauf.daten.map((z: { status: string }) => z.status).sort()).toEqual(["ersetzt", "freigegeben"]);
    expect((await json(await get(`/beteiligungen/${ID.eigen}?stichtag=2025-03-31`))).bewertungsverlauf).toHaveLength(1);

    // Datenbankschutz
    await expect(db.update(s.bewertung).set({ wert: "1.00" }).where(eq(s.bewertung.id, geltend.id))).rejects.toThrow();
    await expect(db.update(s.bewertung).set({ wert: "1.00" }).where(eq(s.bewertung.id, alt.id))).rejects.toThrow();
    await expect(db.delete(s.bewertung).where(eq(s.bewertung.id, geltend.id))).rejects.toThrow();
    await expect(
      db.insert(s.bewertung).values({ beteiligungId: ID.eigen, stichtag: "2025-03-31", wert: "1.00", methode: "sonstige", status: "freigegeben" }),
    ).rejects.toThrow();
  });

  it("wirkt auch auf Stichtage danach: die letzte freigegebene Bewertung gilt, der Entwurf eines späteren Stichtags nicht", async () => {
    const a = await json(await neu(ID.eigen, q1));
    await frei(a.bewertung.id);
    await neu(ID.eigen, { stichtag: "2025-06-30", wert: "999999.00", methode: "dcf", begruendung: "Planung" });
    expect(await portfoliowert("2025-06-30")).toBe("120000.00");
    expect((await json(await get(`/fonds/${ID.fonds}/bewertungen?stichtag=2025-06-30`))).daten).toHaveLength(1);
  });

  it("ein gespeicherter Snapshot gilt nach der Freigabe als veraltet und enthält nach der Neuberechnung die Bewertung", async () => {
    const vorher = await json(await get(`/fonds/${ID.fonds}/uebersicht?stichtag=2025-03-31`));
    expect(vorher.snapshot).toMatchObject({ veraltet: false });
    const d = await json(await neu(ID.eigen, q1));
    await frei(d.bewertung.id);
    const nachher = await json(await get(`/fonds/${ID.fonds}/uebersicht?stichtag=2025-03-31`));
    expect(nachher.snapshot.veraltet).toBe(true);
    const neuBerechnet = await post(`/fonds/${ID.fonds}/neuberechnen?stichtag=2025-03-31`);
    expect(neuBerechnet.status).toBe(202);
    await verarbeiteNeuberechnung(db, { fondsId: ID.fonds, stichtag: "2025-03-31" });
    const danach = await json(await get(`/fonds/${ID.fonds}/uebersicht?stichtag=2025-03-31`));
    expect(danach.snapshot.veraltet).toBe(false);
    expect(danach.portfoliowert).toBe("120000.00");
  });

  it("Systembuchungen (Insolvenz) sind sofort freigegeben und ersetzen die geltende Bewertung", async () => {
    await post(`/investments/${ID.eigen}/transactions`, { type: "commitment", valueDate: "2025-01-01", amount: "100000" });
    await post(`/investments/${ID.eigen}/transactions`, { type: "disbursement", valueDate: "2025-02-01", amount: "100000" });
    const a = await json(await neu(ID.eigen, q1));
    await frei(a.bewertung.id);
    await post(`/beteiligungen/${ID.eigen}/insolvenz`, { datum: "2025-03-31" }, "bearbeiter");
    const zeilen = await db.select().from(s.bewertung).where(and(eq(s.bewertung.beteiligungId, ID.eigen), eq(s.bewertung.stichtag, "2025-03-31")));
    expect(zeilen.map((z) => z.status).sort()).toEqual(["ersetzt", "freigegeben"]);
    const geltend = zeilen.find((z) => z.status === "freigegeben")!;
    expect(geltend).toMatchObject({ wert: "0.00", erstelltVon: await benutzer("bearbeiter"), freigegebenVon: "system:ereignis" });
    expect(await portfoliowert("2025-03-31")).toBe("0.00");
  });
});

describe("Massen-Neubewertung", () => {
  const freigegeben = async (beteiligungId: string, stichtag: string, wert: string, methode: s.Bewertung["methode"] = "letzte_runde") => {
    const d = await json(await neu(beteiligungId, { stichtag, wert, methode, begruendung: "Vorrunde" }, "a"));
    expect((await frei(d.bewertung.id, "b")).status).toBe(200);
  };
  const runde = (koerper: object, akteur = "ersteller") => post(`/fonds/${ID.fonds}/bewertungsrunde`, koerper, akteur);

  it("fortschreiben: Entwürfe für aktive Beteiligungen ohne Bewertung am Stichtag, nur freigegeben zählt, ein Klick gibt alle frei", async () => {
    await freigegeben(ID.eigen, "2025-03-31", "100000.00");
    await freigegeben(ID.darlehen, "2025-03-31", "50000.00", "anschaffungskosten");
    // wandel hat keine frühere Bewertung, eigen hat schon eine zum Stichtag 2025-06-30
    await freigegeben(ID.eigen, "2025-06-30", "130000.00");
    await leereAuftraege(db);

    const antwort = await runde({ stichtag: "2025-06-30", vorschlag: "fortschreiben" });
    expect(antwort.status).toBe(201);
    const d = await json(antwort);
    expect(d.runde).toMatchObject({ status: "entwurf", vorschlag: "fortschreiben", stichtag: "2025-06-30", erstelltVon: await benutzer("ersteller") });
    expect(d.bewertungen).toHaveLength(1);
    expect(d.bewertungen[0]).toMatchObject({ beteiligungId: ID.darlehen, wert: "50000.00", methode: "anschaffungskosten", status: "entwurf", bewertungsrundeId: d.runde.id });
    expect(d.uebersprungen.map((u: { grund: string }) => u.grund).sort()).toEqual(["bewertung_vorhanden", "keine_vorherige_bewertung"]);
    const statusAmStichtag = async () => (await json(await get(`/fonds/${ID.fonds}/bewertungen?stichtag=2025-06-30`))).daten.map((b: { status: string }) => b.status).sort();
    expect(await statusAmStichtag()).toEqual(["entwurf", "freigegeben"]);

    // zweite offene Runde zum selben Stichtag: nicht erlaubt
    expect((await json(await runde({ stichtag: "2025-06-30", vorschlag: "fortschreiben" }))).error.code).toBe("valuation_round_open");

    const selbst = await post(`/bewertungsrunden/${d.runde.id}/freigeben`, undefined, "ersteller");
    expect(selbst.status).toBe(409);
    expect((await json(selbst)).error.code).toBe("four_eyes_violated");
    expect(await statusAmStichtag()).toEqual(["entwurf", "freigegeben"]);

    const ok = await post(`/bewertungsrunden/${d.runde.id}/freigeben`, undefined, "pruefer");
    expect(ok.status).toBe(200);
    expect(await json(ok)).toMatchObject({ freigegeben: 1, runde: { status: "freigegeben", freigegebenVon: await benutzer("pruefer") } });
    expect(await statusAmStichtag()).toEqual(["freigegeben", "freigegeben"]);
    expect(await portfoliowert("2025-06-30")).toBe("180000.00");
    const lesen = await json(await get(`/bewertungsrunden/${d.runde.id}`));
    expect(lesen.bewertungen.every((b: { status: string }) => b.status === "freigegeben")).toBe(true);
    // Einträge und übersprungene Positionen nennen die Organisation (direkter Link in die Unternehmensakte).
    expect(lesen.bewertungen.map((b: { organisationId: string }) => b.organisationId)).toEqual([ID.orgB]);
    expect(lesen.uebersprungen.map((u: { organisationId: string }) => u.organisationId).sort()).toEqual([ID.orgA, ID.orgC].sort());
    // erneut freigeben: Status ungültig
    expect((await json(await post(`/bewertungsrunden/${d.runde.id}/freigeben`, undefined, "dritter"))).error.code).toBe("valuation_status_invalid");
  });

  it("letzte_runde: Preis je Anteil der letzten Runde mal Anteile des Fonds; ohne Anteile wird fortgeschrieben", async () => {
    const r1 = "00000000-0000-4000-8000-0000000000e1";
    const r2 = "00000000-0000-4000-8000-0000000000e2";
    await db.insert(s.finanzierungsrunde).values([
      { id: r1, organisationId: ID.orgA, bezeichnung: "Seed", datum: "2025-01-10", preMoney: "1000000.00", postMoney: "1200000.00", preisJeAnteil: "2.0000", anteileGesamtNach: "600000" },
      { id: r2, organisationId: ID.orgA, bezeichnung: "Serie A", datum: "2025-05-10", preMoney: "3000000.00", postMoney: "3500000.00", preisJeAnteil: "5.0000", anteileGesamtNach: "700000" },
    ]);
    await db.insert(s.rundenposition).values([
      { rundeId: r1, fondsId: ID.fonds, betrag: "100000.00", anteile: "50000", rolle: "lead" },
      { rundeId: r2, fondsId: ID.fonds, betrag: "50000.00", anteile: "10000", rolle: "co" },
    ]);
    await freigegeben(ID.darlehen, "2025-03-31", "40000.00", "anschaffungskosten");
    const d = await json(await runde({ stichtag: "2025-06-30", vorschlag: "letzte_runde" }));
    const eigen = d.bewertungen.find((b: { beteiligungId: string }) => b.beteiligungId === ID.eigen);
    // 60.000 Anteile × 5,00
    expect(eigen).toMatchObject({ wert: "300000.00", methode: "letzte_runde" });
    expect(eigen.begruendung).toContain("Serie A");
    const darlehen = d.bewertungen.find((b: { beteiligungId: string }) => b.beteiligungId === ID.darlehen);
    expect(darlehen).toMatchObject({ wert: "40000.00", methode: "anschaffungskosten" });
    expect(darlehen.begruendung).toContain("Fortgeschrieben");
    // Vor dem Stichtag der zweiten Runde zählt nur die erste: 50.000 × 2,00
    const frueh = await json(await runde({ stichtag: "2025-04-30", vorschlag: "letzte_runde" }));
    expect(frueh.bewertungen.find((b: { beteiligungId: string }) => b.beteiligungId === ID.eigen).wert).toBe("100000.00");
  });

  it("eine verworfene Runde verwirft ihre Entwürfe; inaktive Beteiligungen sind nicht dabei", async () => {
    await db.update(s.beteiligung).set({ status: "exit" }).where(eq(s.beteiligung.id, ID.wandel));
    await freigegeben(ID.eigen, "2025-03-31", "1.00");
    await freigegeben(ID.darlehen, "2025-03-31", "2.00");
    const d = await json(await runde({ stichtag: "2025-06-30", vorschlag: "fortschreiben" }));
    expect(d.bewertungen).toHaveLength(2);
    const v = await post(`/bewertungsrunden/${d.runde.id}/verwerfen`, undefined, "ersteller");
    expect(await json(v)).toMatchObject({ status: "verworfen" });
    const zeilen = await db.select().from(s.bewertung).where(eq(s.bewertung.bewertungsrundeId, d.runde.id));
    expect(zeilen.every((z) => z.status === "verworfen")).toBe(true);
    expect(await portfoliowert("2025-06-30")).toBe("3.00");
    expect((await runde({ stichtag: "morgen", vorschlag: "fortschreiben" })).status).toBe(400);
    expect((await runde({ stichtag: "2025-06-30", vorschlag: "zufall" })).status).toBe(400);
    expect((await post(`/fonds/00000000-0000-4000-8000-0000000000ff/bewertungsrunde`, { stichtag: "2025-06-30", vorschlag: "fortschreiben" })).status).toBe(404);
  });
});

it("fixiert Richtlinienversion, Referenz, Datenlücken und höchsten Abschlag im freizugebenden Bogen", async () => {
  const policy = { name: "Beispielrichtlinie", roundChecks: [], criteria: [
    { key: "liquiditaet", question: "Wie entwickelt sich die Liquidität?", help: "", observation: "Stabil", levels: [{ discountPercent: 25, label: "Rückgang" }], metrics: ["cash_position"] },
    { key: "umsatz", question: "Wie entwickelt sich der Umsatz?", help: "", observation: "Stabil", levels: [{ discountPercent: 10, label: "Rückgang" }], metrics: ["revenue"] },
  ] };
  const richtlinie = await post("/api/v1/valuation-policies", policy);
  expect(richtlinie.status).toBe(201);
  const { version } = await json(richtlinie);
  const referenz = await post(`/api/v1/investments/${ID.eigen}/valuation-references`, { asOfDate: "2025-01-15", value: "100000.00", source: "entry", justification: "Erster Ansatz" });
  expect(referenz.status).toBe(201);
  const { id: referenceId } = await json(referenz);
  const bogen = {
    asOfDate: "2025-03-31", policyVersion: version, referenceId, justification: "",
    answers: [
      { key: "liquiditaet", answer: "Gesunken", level: 25, evidence: "Beispielbeleg", notes: "" },
      { key: "umsatz", answer: "Gesunken", level: 10, evidence: "", notes: "Nachweis ausstehend" },
    ],
  };
  const pfad = `/api/v1/investments/${ID.eigen}/valuation-sheets`;
  expect((await post(pfad, { ...bogen, value: "1.00" }, "ersteller")).status).toBe(400);
  const antwort = await post(pfad, bogen, "ersteller");
  expect(antwort.status).toBe(201);
  const entwurf = await json(antwort);
  expect(entwurf.valuationSheet).toMatchObject({ policyVersion: version, referenceId, discountPercent: 25, proposedValue: "75000.00", missing: ["cash_position", "revenue"] });
  expect(entwurf.justification).toBe(`Bewertungsrichtlinie v${version}`);
  expect(entwurf.valuationRoundId).toBeTruthy();
  const weiterer = await neu(ID.darlehen, { stichtag: "2025-03-31", wert: "100", methode: "anschaffungskosten" });
  expect(weiterer.status).toBe(201);
  expect((await json(weiterer)).bewertung.bewertungsrundeId).toBe(entwurf.valuationRoundId);
  const arbeitsraum = await get(`/api/v1/funds/${ID.fonds}/valuation-workspace?asOfDate=2025-03-31`);
  expect(arbeitsraum.status).toBe(200);
  expect(portfolioVonApi(await json(arbeitsraum)).zeilen).toEqual(expect.arrayContaining([
    expect.objectContaining({ beteiligungId: ID.eigen, entwurf: expect.objectContaining({ id: entwurf.id }) }),
  ]));
  expect((await frei(entwurf.id, "ersteller")).status).toBe(409);
  expect((await frei(entwurf.id, "pruefer")).status).toBe(200);
});

/** Rückmeldung aus dem Bewertungstest: Abweichung vom Vorschlag mit eigener Begründung; Stufe ohne Antwort bleibt offen. */
it("verlangt für einen abweichenden Wert eine eigene Begründung und hält eine Stufe ohne Antwort als offen fest", async () => {
  const { version } = await json(await post("/api/v1/valuation-policies", { name: "Beispiel", roundChecks: [], criteria: [
    { key: "markt", question: "Markt?", help: "", observation: "Stabil", levels: [{ discountPercent: 20, label: "Rückgang" }], metrics: [] },
  ] }));
  const { id: referenceId } = await json(await post(`/api/v1/investments/${ID.eigen}/valuation-references`, { asOfDate: "2025-01-15", value: "1000.00", source: "entry", justification: "Erster Ansatz" }));
  const pfad = `/api/v1/investments/${ID.eigen}/valuation-sheets`;
  const bogen = { asOfDate: "2025-03-31", policyVersion: version, referenceId, justification: "Allgemeine Begründung", answers: [{ key: "markt", answer: "", level: 20, evidence: "", notes: "" }] };
  // Nur die allgemeine Begründung genügt für eine Abweichung nicht mehr.
  const ohne = await post(pfad, { ...bogen, value: "700.00" }, "ersteller");
  expect(ohne.status).toBe(400);
  expect((await json(ohne)).error.code).toBe("valuation_override_justification");
  const mit = await post(pfad, { ...bogen, value: "700.00", overrideJustification: "Vergleichstransaktion liegt niedriger." }, "ersteller");
  expect(mit.status, await mit.clone().text()).toBe(201);
  expect((await json(mit)).valuationSheet).toMatchObject({
    proposedValue: "800.00", overrideJustification: "Vergleichstransaktion liegt niedriger.", missing: ["criterion:markt"],
  });
  // Ohne allgemeine Begründung trägt die Bewertung die Begründung der Abweichung (Liste, Meldungen).
  const nurAbweichung = await post(pfad, { ...bogen, asOfDate: "2025-09-30", justification: "", answers: [{ key: "markt", answer: "Rückgang", level: 20, evidence: "", notes: "" }], value: "700.00", overrideJustification: "Vergleichstransaktion liegt niedriger." }, "ersteller");
  expect(nurAbweichung.status, await nurAbweichung.clone().text()).toBe(201);
  expect((await json(nurAbweichung)).justification).toBe("Vergleichstransaktion liegt niedriger.");
  // Ohne Abweichung wird keine Begründung der Abweichung gespeichert.
  const gleich = await post(pfad, { ...bogen, asOfDate: "2025-06-30", value: "800.00", overrideJustification: "Nicht nötig" }, "ersteller");
  expect(gleich.status, await gleich.clone().text()).toBe(201);
  expect((await json(gleich)).valuationSheet.overrideJustification).toBeUndefined();
});

it("speichert Kriterien ohne Abschlagsstufen und akzeptiert offen oder 0 Prozent im Bogen", async () => {
  const kriterium = { key: "markt", question: "Was hat sich im Markt verändert?", help: "", observation: "Entwicklung dokumentiert", levels: [], metrics: [] };
  const richtlinie = await post("/api/v1/valuation-policies", { name: "Marktbeobachtung", roundChecks: [], criteria: [kriterium] });
  expect(richtlinie.status).toBe(201);
  const { version, criteria } = await json(richtlinie);
  expect(criteria).toEqual([kriterium]);

  const pfad = `/api/v1/investments/${ID.eigen}`;
  const referenz = await post(`${pfad}/valuation-references`, { asOfDate: "2025-01-15", value: "100000.00", source: "entry", justification: "Erster Ansatz" });
  expect(referenz.status).toBe(201);
  const { id: referenceId } = await json(referenz);
  const bogen = (asOfDate: string, level: number | null, justification = "") => post(`${pfad}/valuation-sheets`, {
    asOfDate, policyVersion: version, referenceId, justification,
    answers: [{ key: kriterium.key, answer: "Entwicklung erfasst.", level, evidence: "", notes: "" }],
  }, "ersteller");

  const ungueltig = await bogen("2025-03-31", 1);
  expect(ungueltig.status).toBe(400);
  expect((await json(ungueltig)).error.code).toBe("valuation_answers_invalid");

  const beobachtet = await bogen("2025-03-31", 0);
  expect(beobachtet.status).toBe(201);
  expect((await json(beobachtet)).valuationSheet).toMatchObject({
    policyVersion: version, discountPercent: 0, proposedValue: "100000.00", missing: [], answers: [{ key: "markt", level: 0 }],
  });

  const offen = await bogen("2025-06-30", null, "Die Beobachtung wird nachgereicht.");
  expect(offen.status).toBe(201);
  expect((await json(offen)).valuationSheet).toMatchObject({
    discountPercent: 0, proposedValue: "100000.00", missing: ["criterion:markt"], answers: [{ key: "markt", level: null }],
  });
});

it("erlaubt der Erfassung nur den eigenen Bogen zu ändern und zu verwerfen und setzt Freigaben zurück", async () => {
  const autor = person("bogen-autor", { rollen: { [ID.fonds]: "bearbeiter" } });
  const fremd = person("bogen-fremd", { rollen: { [ID.fonds]: "bearbeiter" } });
  expect((await patch(`/fonds/${ID.fonds}`, { bewertungsfreigaben: 2 })).status).toBe(200);
  const { version } = await json(await post("/api/v1/valuation-policies", {
    name: "Beispiel", roundChecks: [], criteria: [{ key: "markt", question: "Markt?", help: "", observation: "Stabil", levels: [], metrics: [] }],
  }));
  const basis = `/api/v1/investments/${ID.eigen}`;
  const { id: referenceId } = await json(await post(`${basis}/valuation-references`, { asOfDate: "2025-01-15", value: "5000", source: "entry", justification: "Erster Ansatz" }));
  const speichern = (als: typeof autor, werte: object) => app.requestApi(`/investments/${ID.eigen}/valuation-sheets`, {
    method: "POST", als, headers: { "content-type": "application/json" }, body: JSON.stringify({
      asOfDate: "2025-03-31", policyVersion: version, referenceId, justification: "",
      answers: [{ key: "markt", answer: "Geprüft", level: 0, evidence: "", notes: "" }], ...werte,
    }),
  });
  const roh = await speichern(autor, {});
  expect(roh.status, await roh.clone().text()).toBe(201);
  const entwurf = await json(roh);
  expect((await frei(entwurf.id)).status).toBe(200);
  const aenderung = { draftId: entwurf.id, justification: "Neu geprüft" };
  expect((await speichern(fremd, aenderung)).status).toBe(403);
  const neu = await speichern(autor, aenderung);
  expect(neu.status, await neu.clone().text()).toBe(200);
  expect(await json(neu)).toMatchObject({ id: entwurf.id, justification: "Neu geprüft", approvals: [] });
  const verwerfen = (als: typeof autor) => app.requestApi(`/valuations/${entwurf.id}/discard`, { method: "POST", als });
  expect((await verwerfen(fremd)).status).toBe(403);
  expect((await verwerfen(autor)).status).toBe(200);
  expect((await json(await get(`/bewertungsrunden/${entwurf.valuationRoundId}`))).runde.status).toBe("verworfen");
});

it("zeigt zum aktuellen Stichtag keine offene Bewertung für bereits ausgeschiedene Beteiligungen", async () => {
  await db.update(s.beteiligung).set({ status: "exit" }).where(eq(s.beteiligung.id, ID.eigen));
  const [instrument] = await db.select().from(s.instrument).where(eq(s.instrument.beteiligungId, ID.eigen));
  await db.insert(s.vorgang).values({ beteiligungId: ID.eigen, instrumentId: instrument!.id, art: "rueckfluss", valuta: "2025-06-30", betrag: "50" });
  const laden = async (datum: string) => portfolioVonApi(await json(await get(`/api/v1/funds/${ID.fonds}/valuation-workspace?asOfDate=${datum}`))).zeilen;
  expect(await laden("2025-03-31")).toContainEqual(expect.objectContaining({ beteiligungId: ID.eigen, aktiv: true }));
  expect(await laden("2025-09-30")).not.toContainEqual(expect.objectContaining({ beteiligungId: ID.eigen }));
});

it("berechnet die Jahresendprüfung und verlangt bei älteren Anlagen eine gesonderte Begründung", async () => {
  const alt = { ...q1, stichtag: "2025-03-31", wert: "80.00" };
  const { bewertung: bestand } = await json(await neu(ID.eigen, alt));
  expect((await frei(bestand.id)).status).toBe(200);
  const [instrument] = await db.select().from(s.instrument).where(eq(s.instrument.beteiligungId, ID.eigen));
  await db.insert(s.vorgang).values({ beteiligungId: ID.eigen, instrumentId: instrument!.id, art: "auszahlung", valuta: "2025-01-15", betrag: "90" });
  expect((await patch(`/fonds/${ID.fonds}`, { bewertungspruefung: { aktiv: true, begruendungMonate: 12, grossMonate: 24, grossProzent: 15 } }, "verwalter")).status).toBe(200);
  const stichtag = "2026-12-31";
  const { runde, bewertungen } = await json(await post(`/fonds/${ID.fonds}/bewertungsrunden`, { stichtag, vorschlag: "fortschreiben" }, "ersteller"));
  const pfad = `/bewertungsrunden/${runde.id}`;
  const fehlt = await frei(bewertungen[0].id);
  expect(fehlt.status).toBe(400);
  expect(await json(fehlt)).toMatchObject({ error: { code: "valuation_round_memo_required", beteiligungId: ID.eigen } });
  const oeffentlich = await app.requestApi(`/valuation-rounds/${runde.id}`);
  expect(oeffentlich.status).toBe(200);
  expect(await json(oeffentlich)).toMatchObject({
    check: { valuationReviewRequired: true, reviewThresholds: { justificationMonths: 12, concentrationMonths: 24, concentrationPercent: 15 } },
  });
  const detail = await json(await get(pfad));
  expect(detail.pruefung.pruefpflicht).toBe(true);
  expect(detail.pruefung.positionen).toContainEqual(expect.objectContaining({
    beteiligungId: ID.eigen, memo: null, begruendungNoetig: true,
    hgb: expect.objectContaining({ grund: "no_discount_or_down_round", betrag: null, buchwert: "90.00" }),
  }));
  expect((await put(`${pfad}/memos/${ID.eigen}`, { notiz: "Bewertung geprüft", begruendung: "", nebenkosten: null }, "ersteller")).status).toBe(200);
  expect(await json(await frei(bewertungen[0].id))).toMatchObject({ error: {
    code: "valuation_round_justification_required", beteiligungId: ID.eigen, investmentName: "Alpha Beispiel",
  } });
  const memo = { notiz: "Bewertung geprüft", begruendung: "Die Planannahmen und die Finanzierung wurden abgeglichen.", nebenkosten: "5.00" };
  const a = await put(`${pfad}/memos/${ID.eigen}`, memo, "ersteller");
  expect(a.status, await a.clone().text()).toBe(200);
  expect((await json(await get(pfad))).pruefung.positionen).toContainEqual(expect.objectContaining({
    beteiligungId: ID.eigen, memo, hgb: expect.objectContaining({ buchwert: "95.00", betrag: null }),
  }));
  expect((await frei(bewertungen[0].id)).status).toBe(200);
  expect(await db.select().from(s.vorgang).where(eq(s.vorgang.art, "wertberichtigung"))).toHaveLength(0);
});

it("gibt vollständige Jahresentwürfe frei und meldet jede übersprungene Beteiligung", async () => {
  for (const id of [ID.eigen, ID.darlehen]) {
    const { bewertung } = await json(await neu(id, q1));
    expect((await frei(bewertung.id)).status).toBe(200);
  }
  expect((await patch(`/fonds/${ID.fonds}`, { bewertungspruefung: { aktiv: true, begruendungMonate: 12, grossMonate: 24, grossProzent: 15 } }, "verwalter")).status).toBe(200);
  const { runde } = await json(await post(`/fonds/${ID.fonds}/bewertungsrunden`, {
    stichtag: "2026-12-31", vorschlag: "fortschreiben",
  }, "ersteller"));
  const pfad = `/bewertungsrunden/${runde.id}`;
  expect((await put(`${pfad}/memos/${ID.eigen}`, { notiz: "Geprüft", begruendung: "Unterlagen abgeglichen", nebenkosten: null }, "ersteller")).status).toBe(200);
  const antwort = await post(`${pfad}/freigeben`, undefined, "pruefer");
  expect(antwort.status, await antwort.clone().text()).toBe(200);
  expect(await json(antwort)).toMatchObject({
    freigegeben: 1, ausstehend: 0, runde: { status: "entwurf" },
    blockiert: [{ beteiligungId: ID.darlehen, code: "valuation_round_memo_required", organisation: expect.any(String) }],
  });
  const { bewertungen } = await json(await get(pfad));
  expect(bewertungen).toEqual(expect.arrayContaining([
    expect.objectContaining({ beteiligungId: ID.eigen, status: "freigegeben" }),
    expect.objectContaining({ beteiligungId: ID.darlehen, status: "entwurf" }),
  ]));
});

it("lässt ältere Halbjahresrunden auch nach dem Einschalten der Pflichtangaben frei", async () => {
  const { bewertung: bestand } = await json(await neu(ID.eigen, q1));
  expect((await frei(bestand.id)).status).toBe(200);
  const { bewertungen } = await json(await post(`/fonds/${ID.fonds}/bewertungsrunden`, {
    stichtag: "2026-06-30", vorschlag: "fortschreiben",
  }, "ersteller"));
  expect((await patch(`/fonds/${ID.fonds}`, { bewertungspruefung: { aktiv: true, begruendungMonate: 12, grossMonate: 24, grossProzent: 15 } }, "verwalter")).status).toBe(200);
  expect((await frei(bewertungen[0].id)).status).toBe(200);
});

it("korrigiert eine freigegebene Bewertung wahlweise mit Bogen oder freiem Wert, in beide Richtungen", async () => {
  const { version } = await json(await post("/api/v1/valuation-policies", { name: "Korrektur", roundChecks: [], criteria: [
    { key: "markt", question: "Markt?", help: "", observation: "Stabil", levels: [], metrics: [] },
  ] }));
  const { id: referenceId } = await json(await post(`/api/v1/investments/${ID.eigen}/valuation-references`, { asOfDate: "2025-01-15", value: "1000.00", source: "entry", justification: "Erster Ansatz" }));
  const bogen = () => post(`/api/v1/investments/${ID.eigen}/valuation-sheets`, {
    asOfDate: "2025-03-31", policyVersion: version, referenceId, justification: "", answers: [{ key: "markt", answer: "Stabil", level: 0, evidence: "", notes: "" }],
  }, "ersteller");
  const frei1 = await neu(ID.eigen, q1);
  expect(frei1.status, await frei1.clone().text()).toBe(201);
  const erster = (await json(frei1)).bewertung.id as string;
  expect((await frei(erster)).status).toBe(200);
  // Freier Wert freigegeben, Korrektur mit Bogen.
  const mitBogen = await bogen();
  expect(mitBogen.status, await mitBogen.clone().text()).toBe(201);
  const blatt = await json(mitBogen);
  expect((await frei(blatt.id)).status).toBe(200);
  // Bogen freigegeben, Korrektur mit freiem Wert.
  const zurueck = await neu(ID.eigen, { ...q1, wert: "130000.00" });
  expect(zurueck.status, await zurueck.clone().text()).toBe(201);
  const dritter = (await json(zurueck)).bewertung;
  expect((await frei(dritter.id)).status).toBe(200);
});
