import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { eq, sql } from "drizzle-orm";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legeInvestorAn, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { heute } from "../schreiben";
import { letztesQuartalsende } from "../routen/quartal";
import { tageZwischen } from "@carraway/rechenkern";

/**
 * Heute (Entscheidung 531): `GET /today` sammelt, was für die Person offen ist. Die Rechte-Matrix prüft je Person die Quellen: Bereich und Fonds
 * filtern auf dem Server, ohne Bereich bleibt die Quelle leer (kein 403), Investor-Benutzer erhalten 403, API-Schlüssel keine Freigaben. Wer einen
 * Entwurf angelegt oder geändert hat, sieht ihn nicht zur Freigabe. Die Zahlen stimmen mit den Fachseiten überein. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const F1 = "00000000-0000-4000-8000-0000000000d1";
const F2 = "00000000-0000-4000-8000-0000000000d2";
const ADMIN = person("heute-admin", { globalVerwalter: true });
const freigeberEins = person("heute-freigeber-f1");
const betrachterEins = person("heute-betrachter-f1");
const bearbeiterEntwurf = person("heute-bearbeiter-entwurf");
const nurKontakte = person("heute-nur-kontakte");
const INVESTOR = person("heute-investor");
let kontakteId = "";

type Abschnitt = { source: string; rows: { id: string; fundId: string | null; count: number | null; overdue: boolean; path: string }[]; truncated: boolean; counted: boolean };
const holen = (pfad: string, als: Testperson = ADMIN) => t.requestApi(pfad, { als });
async function heuteVon(als: Testperson) {
  const antwort = await holen("/today", als);
  expect(antwort.status).toBe(200);
  const d = (await json(antwort)) as { sections: Abschnitt[]; count: number };
  const quelle = (name: string) => d.sections.find((a) => a.source === name)?.rows ?? [];
  return { ...d, quelle };
}

beforeAll(async () => {
  await leeren(db);
  await db.insert(s.fonds).values([
    { id: F1, name: "Tagesfonds Eins", kurzname: "TF1", vintage: 2024, zeichnungskapital: "10000000.00" },
    { id: F2, name: "Tagesfonds Zwei", kurzname: "TF2", vintage: 2025, zeichnungskapital: "10000000.00" },
  ]);
  const [org] = await db.insert(s.organisation).values({ name: "Morgenrot Analytik GmbH", art: "unternehmen" }).returning();
  const positionen = await db.insert(s.beteiligung)
    .values([F1, F2].map((fondsId) => ({ fondsId, organisationId: org!.id, instrument: "offene_beteiligung" as const, erstinvestment: "2024-03-01" })))
    .returning();
  for (const b of positionen) {
    await db.insert(s.bewertung).values({ beteiligungId: b.id, stichtag: "2026-06-30", wert: "1200000.00", methode: "sonstige", status: "entwurf", erstelltVon: "jemand-anderes" });
  }

  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const rolle = async (name: string, areas: string[]) => (await json(await anfrage("/permissions/roles", { name, areas }))).id as string;
  const gruppe = async (name: string, fundAreas: Record<string, string[]>, areas: string[], mitglied: Testperson, level: string) => {
    const id = await legePersonAn(db, mitglied);
    const antwort = await anfrage("/permissions/groups", { name, level, fundsRestricted: true, areasPerFund: true, fundIds: Object.keys(fundAreas), fundAreas, roleIds: [await rolle(name, areas)], memberIds: [id] });
    expect(antwort.status, name).toBe(201);
    return id;
  };
  await gruppe("Freigabe am ersten Fonds", { [F1]: ["portfolio", "finance"] }, ["portfolio", "finance"], freigeberEins, "approver");
  await gruppe("Lesen am ersten Fonds", { [F1]: ["portfolio", "finance"] }, ["portfolio", "finance"], betrachterEins, "viewer");
  const bearbeiterId = await gruppe("Finanzen mit Freigabe", { [F1]: ["finance"] }, ["finance"], bearbeiterEntwurf, "approver");
  kontakteId = await gruppe("Nur Kontakte", { [F1]: ["contacts"], [F2]: ["contacts"] }, ["contacts"], nurKontakte, "editor");
  await legeInvestorAn(db, INVESTOR, [org!.id]);

  // Kapitalbuchung: angelegt von jemand anderem, danach geändert von `bearbeiterEntwurf` (Urheber, darf nicht freigeben).
  await db.insert(s.kapitalbuchungEntwurf).values({
    fondsId: F1, art: "fondsbewegung", eingabe: {}, valuta: "2026-06-30", betrag: "1000.00",
    pruefwerte: { valuta: "2026-06-30", betrag: "1000.00", aufteilung: [] }, erstelltVon: "jemand-anderes", entwurfUrheber: [bearbeiterId],
  });
  // Wiedervorlage für die Person mit Kontakten, gestern fällig (überfällig).
  const gestern = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await db.insert(s.aktivitaet).values({ art: "notiz", datum: gestern, titel: "Rückruf vereinbaren", organisationId: org!.id, wiedervorlage: gestern, zustaendig: kontakteId });
  // Eingang des Dealflows: ein offener Deal ohne Zuständige.
  await db.insert(s.deal).values({ organisationId: org!.id, fondsId: F1, titel: "Neuer Eingang" });
});
afterAll(async () => {
  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  await leeren(db);
  await pool.end();
});

describe("GET /today: Rechte-Matrix", () => {
  it("globale Verwalter: Freigaben aller Fonds, Eingang als eine Zeile, keine fremden Wiedervorlagen", async () => {
    const h = await heuteVon(ADMIN);
    expect(h.quelle("valuations").map((z) => z.fundId).sort()).toEqual([F1, F2]);
    expect(h.quelle("valuations").every((z) => z.path.includes("/valuation-round?asOf=2026-06-30&freigabe=true"))).toBe(true);
    expect(h.quelle("capitalDrafts")).toHaveLength(1);
    expect(h.quelle("dealInbox")).toEqual([expect.objectContaining({ count: 1, path: "/dealflow?section=inbox" })]);
    expect(h.quelle("followUps")).toEqual([]);
    expect(h.count).toBe(4);
  });

  it("Freigeber am ersten Fonds: nur dieser Fonds; ohne Bereich Dealflow und Kontakte bleiben die Quellen leer", async () => {
    const h = await heuteVon(freigeberEins);
    expect(h.quelle("valuations").map((z) => z.fundId)).toEqual([F1]);
    expect(h.quelle("capitalDrafts").map((z) => z.fundId)).toEqual([F1]);
    expect(h.quelle("dealInbox")).toEqual([]);
    expect(h.quelle("followUps")).toEqual([]);
  });

  it("Vier Augen: wer den Entwurf geändert hat, sieht ihn nicht zur Freigabe", async () => {
    const h = await heuteVon(bearbeiterEntwurf);
    expect(h.quelle("capitalDrafts")).toEqual([]);
  });

  it("Betrachter sehen keine Freigaben", async () => {
    const h = await heuteVon(betrachterEins);
    expect(h.quelle("valuations")).toEqual([]);
    expect(h.quelle("capitalDrafts")).toEqual([]);
    expect(h.count).toBe(0);
  });

  it("nur Kontakte: eigene Wiedervorlage überfällig, keine Freigaben, Zähler gleich", async () => {
    const h = await heuteVon(nurKontakte);
    expect(h.quelle("followUps")).toEqual([expect.objectContaining({ overdue: true, path: expect.stringMatching(/^\/organizations\//) })]);
    expect(h.quelle("valuations")).toEqual([]);
    expect(h.count).toBe(1);
    const zaehler = await json(await holen("/today/count", nurKontakte));
    expect(zaehler).toEqual({ count: 1, overdue: 1 });
  });

  it("liefert für eine Aufgabe den Aufgabenbereich und die Kennung der Zielzeile", async () => {
    const [organisation] = await db.select({ id: s.organisation.id }).from(s.organisation);
    const [aufgabe] = await db.insert(s.aufgabe).values({
      titel: "Unterlagen anfordern",
      organisationId: organisation!.id,
      zustaendig: kontakteId,
      erstelltVon: kontakteId,
    }).returning({ id: s.aufgabe.id });
    try {
      const h = await heuteVon(nurKontakte);
      expect(h.quelle("tasks")).toEqual([expect.objectContaining({
        id: aufgabe!.id,
        path: `/organizations/${organisation!.id}?tab=tasks&highlight=${aufgabe!.id}`,
      })]);
    } finally {
      await db.delete(s.aufgabe).where(eq(s.aufgabe.id, aufgabe!.id));
    }
  });

  it("Investor-Benutzer erhalten 403", async () => {
    expect((await holen("/today", INVESTOR)).status).toBe(403);
    expect((await holen("/today/count", INVESTOR)).status).toBe(403);
  });

  it("API-Schlüssel erhalten keine Freigaben", async () => {
    const schluessel = await json(await t.request("/api-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Tagesabruf", scopes: [{ fundId: F1, permission: "write" }] }) }));
    const antwort = await t.app.request("/api/v1/today", { headers: { authorization: `Bearer ${schluessel.key}` } });
    expect(antwort.status).toBe(200);
    const d = (await antwort.json()) as { sections: Abschnitt[] };
    for (const quelle of ["valuations", "capitalDrafts", "reports", "filings", "vouchers"]) expect(d.sections.find((a) => a.source === quelle)?.rows).toEqual([]);
  });
});

describe("GET /today: gleiche Zahlen wie die Fachseiten", () => {
  it("Bewertungen wie die offenen Freigaben der Übersicht, Eingang wie die Arbeitsliste", async () => {
    const h = await heuteVon(ADMIN);
    const uebersicht = await json(await holen("/portfolio/dashboard", ADMIN));
    const summe = h.quelle("valuations").length;
    expect(summe).toBe((uebersicht.pendingValuations as unknown[]).length);
    const liste = await json(await holen("/dealflow/worklist", ADMIN));
    const unzugeordnet = (liste.deals as { investmentManagerId: string | null; projectLeadId: string | null }[]).filter((d) => d.investmentManagerId === null && d.projectLeadId === null);
    expect(h.quelle("dealInbox")[0]?.count).toBe(unzugeordnet.length);
  });

  it("Fristen im Quartal: offene Schritte nahe der Fälligkeit, nur in sichtbaren Fonds (Rückmeldung aus dem Bewertungstest)", async () => {
    const stichtag = letztesQuartalsende(heute());
    const seit = tageZwischen(stichtag, heute());
    // Meldung in drei Tagen fällig (erscheint), Freigabe erst in 30 Tagen (erscheint noch nicht).
    await db.update(s.fonds).set({ quartalsfristen: { meldungTage: seit + 3, freigabeTage: seit + 30 } }).where(sql`${s.fonds.id} = ${F1}`);
    try {
      const h = await heuteVon(ADMIN);
      expect(h.quelle("deadlines")).toEqual([expect.objectContaining({ id: `frist-${F1}-filing`, fundId: F1, count: 3, overdue: false, path: `/quarter?asOf=${stichtag}` })]);
      expect(h.count).toBe(5);
      // Ohne Bereich Meldewesen kennt die Person den Stand der Meldung nicht und sieht keine Frist.
      expect((await heuteVon(nurKontakte)).quelle("deadlines")).toEqual([]);
    } finally {
      await db.update(s.fonds).set({ quartalsfristen: null }).where(sql`${s.fonds.id} = ${F1}`);
    }
  });

  it("Termine zählen nicht, das Datum ist heute in Berlin", async () => {
    const h = await heuteVon(ADMIN);
    expect(h.sections.find((a) => a.source === "appointments")?.counted).toBe(false);
    expect(heute()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

/**
 * Jede Art der Freigabe gegen ihre Quelle: Wer den nächsten Schritt gehen darf, sieht den Eintrag, wer nicht darf, sieht ihn nicht
 * (andere Stufe, anderer Fonds, anderer Bereich, eigene Vorarbeit).
 */
describe("GET /today: jede Freigabeart gegen ihre Quelle", () => {
  const darf = person("heute-matrix-freigabe");
  const vorarbeit = person("heute-matrix-vorarbeit");
  const nurLesen = person("heute-matrix-lesen");
  const bearbeitet = person("heute-matrix-bearbeiten");
  const andererFonds = person("heute-matrix-fonds");
  const andererBereich = person("heute-matrix-bereich");
  const BEREICHE = ["portfolio", "finance", "reports", "regulatory_reporting", "metrics"];
  const FREIGABEN = ["valuations", "capitalDrafts", "reports", "filings", "vouchers", "interestRuns"];
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const gruppe = async (mitglied: Testperson, level: string, fondsId: string, bereiche: string[]) => {
      const id = await legePersonAn(db, mitglied);
      const rolle = (await json(await anfrage("/permissions/roles", { name: mitglied.name, areas: bereiche }))).id as string;
      const antwort = await anfrage("/permissions/groups", { name: `Matrix ${id}`, level, fundsRestricted: true, areasPerFund: true, fundIds: [fondsId], fundAreas: { [fondsId]: bereiche }, roleIds: [rolle], memberIds: [id] });
      expect(antwort.status).toBe(201);
      return id;
    };
    await gruppe(darf, "approver", F1, BEREICHE);
    const vorarbeitId = await gruppe(vorarbeit, "approver", F1, BEREICHE);
    await gruppe(nurLesen, "viewer", F1, BEREICHE);
    await gruppe(bearbeitet, "editor", F1, BEREICHE);
    await gruppe(andererFonds, "approver", F2, BEREICHE);
    await gruppe(andererBereich, "approver", F1, ["contacts"]);

    const [b] = await db.select({ id: s.beteiligung.id }).from(s.beteiligung).where(eq(s.beteiligung.fondsId, F1));
    const [bericht] = await db.insert(s.bericht).values({ fondsId: F1, stichtag: "2026-06-30", art: "fondsbericht", format: "pdf", sprache: "de", freigabestufen: ["Freigabe"], erstelltVon: vorarbeitId }).returning();
    ids.reports = bericht!.id;
    const [definition] = await db.insert(s.meldeDefinition).values({ schluessel: "test_heute_meldung", version: 1, bezeichnungDe: "Förderbericht", bezeichnungEn: "Funding report", herausgeber: "Beispielstelle", rhythmus: "quartal", format: "csv", gueltigAb: "2026-01-01", definition: {} }).returning();
    const [lauf] = await db.insert(s.meldeLauf).values({
      fondsId: F1, definitionId: definition!.id, definitionSchluessel: "test_heute_meldung", definitionVersion: 1, definition: { meta: { bezeichnungDe: "Förderbericht", bezeichnungEn: "Funding report" } },
      format: "csv", sprache: "de", periodeArt: "quartal", periodeKennung: "2026-Q3", periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", stand: new Date(), freigabestufen: ["Freigabe"], erstelltVon: vorarbeitId,
    }).returning();
    ids.filings = lauf!.id;
    const [voucher] = await db.insert(s.beleg).values({ fondsId: F1, art: "auszahlung", bezugArt: "beteiligung", bezugId: b!.id, sprache: "de", vorlage: {}, daten: {}, erstelltVon: vorarbeitId }).returning();
    ids.vouchers = voucher!.id;
    const laeufe = await db.insert(s.zinslauf).values([
      { fondsId: F1, stichtag: "2026-03-31", status: "berechnet", berechnetVon: vorarbeitId },
      { fondsId: F1, stichtag: "2026-06-30", status: "geprueft", berechnetVon: "jemand-anderes", geprueftVon: vorarbeitId },
      { fondsId: F1, stichtag: "2026-09-30", status: "freigegeben", berechnetVon: vorarbeitId, geprueftVon: "jemand-anderes", freigegebenVon: vorarbeitId },
      { fondsId: F1, stichtag: "2025-12-31", status: "gebucht", berechnetVon: "jemand-anderes" },
      { fondsId: F1, stichtag: "2025-09-30", status: "verworfen", berechnetVon: "jemand-anderes" },
    ]).returning();
    ids.review = laeufe[0]!.id;
    ids.approve = laeufe[1]!.id;
    ids.post = laeufe[2]!.id;

    const [kennzahl] = await db.insert(s.kennzahlDefinition).values({ schluessel: "test_heute_umsatz", bezeichnungDe: "Umsatz", bezeichnungEn: "Revenue", einheit: "EUR", typ: "betrag", kategorie: "finanzen", periodizitaet: "quartal", aggregation: "summe", gueltigAb: "2026-01-01" }).returning();
    const [abfrage] = await db.insert(s.kennzahlAbfrage).values({ beteiligungId: b!.id, periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", faelligAm: "2026-10-15", status: "eingereicht", tokenHash: "heute-matrix", tokenAblauf: new Date(Date.now() + 86_400_000), erstelltVon: vorarbeitId, eingereichtAm: new Date() }).returning();
    await db.insert(s.kennzahlWert).values({ beteiligungId: b!.id, definitionId: kennzahl!.id, periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", szenario: "ist", wert: "100", quelle: "unternehmen", status: "eingereicht", abfrageId: abfrage!.id, erfasstVon: "unternehmen" });
    ids.metrics = abfrage!.id;
  });

  const zeilen = async (als: Testperson, quelle: string) => (await heuteVon(als)).quelle(quelle) as (Abschnitt["rows"][number] & { title: string; titleEn: string | null; detail: string | null })[];
  const kennungen = async (als: Testperson, quelle: string) => (await zeilen(als, quelle)).map((z) => z.id);

  it("wer freigeben darf, sieht jeden Eintrag mit dem Weg auf die Fachseite", async () => {
    expect(await zeilen(darf, "valuations")).toEqual([expect.objectContaining({ fundId: F1, date: "2026-06-30", investmentId: expect.any(String), organizationId: expect.any(String), value: expect.any(String), previousValue: null, currency: "EUR" })]);
    expect(await kennungen(darf, "capitalDrafts")).toHaveLength(1);
    expect(await kennungen(darf, "reports")).toEqual([ids.reports]);
    expect(await kennungen(darf, "vouchers")).toEqual([ids.vouchers]);
    expect(await zeilen(darf, "filings")).toEqual([expect.objectContaining({ id: ids.filings, title: "Förderbericht", titleEn: "Funding report", detail: "2026-Q3" })]);
    expect(await zeilen(darf, "interestRuns")).toEqual(
      ["review", "approve", "post"].map((schritt) => expect.objectContaining({ id: ids[schritt], detail: schritt, path: `/interest-runs/${ids[schritt]}` })),
    );
    expect(await zeilen(darf, "metrics")).toEqual([expect.objectContaining({ id: ids.metrics, count: 1, detail: "2026-07-01/2026-09-30", path: `/funds/${F1}/metrics?requestId=${ids.metrics}` })]);
  });

  it("Vier Augen: eigene Vorarbeit erscheint nicht, Schritte ohne diese Regel schon", async () => {
    for (const quelle of ["reports", "filings", "vouchers"]) expect(await kennungen(vorarbeit, quelle), quelle).toEqual([]);
    // Prüfen und Buchen verlangen keine zweite Person; freigeben darf nicht, wer geprüft hat.
    expect(await kennungen(vorarbeit, "interestRuns")).toEqual([ids.review, ids.post]);
    // Kennzahlen kennen kein Vier-Augen-Prinzip.
    expect(await kennungen(vorarbeit, "metrics")).toEqual([ids.metrics]);
  });

  it("Bearbeiter bestätigen Kennzahlen, geben aber nichts frei", async () => {
    for (const quelle of FREIGABEN) expect(await kennungen(bearbeitet, quelle), quelle).toEqual([]);
    expect(await kennungen(bearbeitet, "metrics")).toEqual([ids.metrics]);
  });

  it.each([["Lesende", nurLesen], ["Freigebende eines anderen Fonds", andererFonds], ["Freigebende eines anderen Bereichs", andererBereich]])("%s sehen nichts davon", async (_, als) => {
    const eigene = new Set(Object.values(ids));
    for (const quelle of [...FREIGABEN, "metrics"]) {
      expect((await zeilen(als, quelle)).filter((z) => eigene.has(z.id) || z.fundId === F1), quelle).toEqual([]);
    }
  });
});
