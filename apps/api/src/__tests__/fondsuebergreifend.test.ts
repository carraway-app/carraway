import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { sql } from "drizzle-orm";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legeInvestorAn, legePersonAn, person, type Testperson } from "./hilfen-auth";

/**
 * Fondsübergreifende Listen (Entscheidung 530): Bewertungen, Kennzahlenabfragen, Berichte und Meldeläufe über alle Fonds. Jede Liste zeigt nur Fonds,
 * an denen die Person den Bereich der Liste hat; ein fremder Fonds im Filter wird abgelehnt. Die Rechte-Matrix trennt die Bereiche je Fonds.
 * Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const F1 = "00000000-0000-4000-8000-0000000000c1";
const F2 = "00000000-0000-4000-8000-0000000000c2";
const ADMIN = person("ueber-admin", { globalVerwalter: true });
const BETRACHTER_F1 = person("ueber-betrachter-f1", { rollen: { [F1]: "betrachter" } });
const portfolioEins = person("ueber-portfolio-f1");
const gemischt = person("ueber-portfolio-f1-kennzahlen-berichte-f2");
const meldewesenZwei = person("ueber-meldewesen-f2");
const nurKontakte = person("ueber-nur-kontakte");
const INVESTOR = person("ueber-investor");
/** Öffentlicher Vertrag (englische Namen), angemeldet als `als`. */
const holen = (pfad: string, als: Testperson = ADMIN) => t.requestApi(pfad, { als });

const LISTEN = {
  bewertungen: "/valuations",
  kennzahlen: "/metrics/metric-requests",
  berichte: "/reports?limit=50",
  meldungen: "/reporting-runs?limit=50",
} as const;
type Liste = keyof typeof LISTEN;

/** Fonds der Zeilen einer Liste, sortiert und ohne Doppelte. */
async function fondsDerListe(liste: Liste, als: Testperson): Promise<{ status: number; fonds: string[] }> {
  const antwort = await holen(LISTEN[liste], als);
  if (antwort.status !== 200) return { status: antwort.status, fonds: [] };
  const d = await json(antwort);
  return { status: 200, fonds: [...new Set((d.data as { fundId: string }[]).map((z) => z.fundId))].sort() };
}

beforeAll(async () => {
  await leeren(db);
  await db.execute(sql`TRUNCATE TABLE melde_datei, melde_freigabe, melde_wert, melde_lauf CASCADE`);
  await db.insert(s.fonds).values([
    { id: F1, name: "Querfonds Eins", kurzname: "QF1", vintage: 2024, zeichnungskapital: "10000000.00" },
    { id: F2, name: "Querfonds Zwei", kurzname: "QF2", vintage: 2025, zeichnungskapital: "10000000.00" },
  ]);
  const [org] = await db.insert(s.organisation).values({ name: "Brückenbau Sensorik GmbH", art: "unternehmen" }).returning();
  const positionen = await db
    .insert(s.beteiligung)
    .values([F1, F2].map((fondsId) => ({ fondsId, organisationId: org!.id, instrument: "offene_beteiligung" as const, erstinvestment: "2024-03-01" })))
    .returning();
  for (const b of positionen) {
    await db.insert(s.bewertung).values([
      { beteiligungId: b.id, stichtag: "2025-12-31", wert: "1000000.00", methode: "letzte_runde", status: "freigegeben" },
      { beteiligungId: b.id, stichtag: "2026-06-30", wert: "1200000.00", methode: "sonstige", status: "entwurf", erstelltVon: "jemand-anderes" },
    ]);
    await db.insert(s.kennzahlAbfrage).values({ beteiligungId: b.id, periodeBeginn: "2026-01-01", periodeEnde: "2026-03-31", faelligAm: "2026-04-30", tokenHash: `hash-${b.id}`, tokenAblauf: new Date("2027-01-01"), erstelltVon: "test" });
    await db.insert(s.bericht).values({ fondsId: b.fondsId, stichtag: "2026-06-30", art: "fondsbericht", format: "pdf", sprache: "de", freigabestufen: [], erstelltVon: "test" });
  }
  const [definition] = await db.select().from(s.meldeDefinition).limit(1);
  await db.insert(s.meldeLauf).values([F1, F2].map((fondsId) => ({
    fondsId, definitionId: definition!.id, definitionSchluessel: definition!.schluessel, definitionVersion: definition!.version, definition: { ...(definition!.definition as object), meta: { bezeichnungDe: "Testmeldung", bezeichnungEn: "Test filing", herausgeber: "Testhaus" } },
    format: definition!.format, sprache: "de", periodeArt: definition!.rhythmus, periodeKennung: "2026-Q1", periodeBeginn: "2026-01-01", periodeEnde: "2026-03-31",
    stand: new Date(), freigabestufen: [], erstelltVon: "test",
  })));

  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const rolle = async (name: string, areas: string[]) => (await json(await anfrage("/permissions/roles", { name, areas }))).id as string;
  const gruppe = async (name: string, fundAreas: Record<string, string[]>, areas: string[], mitglied: Testperson, level = "viewer") => {
    const antwort = await anfrage("/permissions/groups", { name, level, fundsRestricted: true, areasPerFund: true, fundIds: Object.keys(fundAreas), fundAreas, roleIds: [await rolle(name, areas)], memberIds: [await legePersonAn(db, mitglied)] });
    expect(antwort.status, name).toBe(201);
  };
  await gruppe("Portfolio am ersten Fonds", { [F1]: ["portfolio"] }, ["portfolio"], portfolioEins, "approver");
  await gruppe("Portfolio eins, Kennzahlen und Berichte zwei", { [F1]: ["portfolio"], [F2]: ["metrics", "reports"] }, ["portfolio", "metrics", "reports"], gemischt);
  await gruppe("Meldewesen am zweiten Fonds", { [F2]: ["regulatory_reporting"] }, ["regulatory_reporting"], meldewesenZwei);
  await gruppe("Nur Kontakte", { [F1]: ["contacts"], [F2]: ["contacts"] }, ["contacts"], nurKontakte);
  await legePersonAn(db, BETRACHTER_F1);
  await legeInvestorAn(db, INVESTOR, [org!.id]);
});
afterAll(async () => {
  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  await db.execute(sql`TRUNCATE TABLE melde_datei, melde_freigabe, melde_wert, melde_lauf CASCADE`);
  await leeren(db);
  await pool.end();
});

/** Erwartung je Liste: Fonds der Zeilen; 403, wenn die Person den Bereich an keinem Fonds hat. */
type Erwartung = Record<Liste, string[] | 403>;
const KEINE: Erwartung = { bewertungen: 403, kennzahlen: 403, berichte: 403, meldungen: 403 };

describe("Rechte-Matrix der fondsübergreifenden Listen", () => {
  it.each<[string, Testperson, Erwartung]>([
    ["Verwalter global", ADMIN, { bewertungen: [F1, F2], kennzahlen: [F1, F2], berichte: [F1, F2], meldungen: [F1, F2] }],
    ["Betrachter am ersten Fonds (alle Bereiche dort)", BETRACHTER_F1, { bewertungen: [F1], kennzahlen: [F1], berichte: [F1], meldungen: [F1] }],
    ["nur Portfolio an Fonds 1", portfolioEins, { ...KEINE, bewertungen: [F1] }],
    ["Portfolio an Fonds 1, Kennzahlen und Berichte an Fonds 2", gemischt, { bewertungen: [F1], kennzahlen: [F2], berichte: [F2], meldungen: 403 }],
    ["nur Meldewesen an Fonds 2", meldewesenZwei, { ...KEINE, meldungen: [F2] }],
    ["nur Kontakte", nurKontakte, KEINE],
    ["Investor", INVESTOR, KEINE],
  ])("%s", async (_name, als, erwartung) => {
    for (const liste of Object.keys(LISTEN) as Liste[]) {
      const { status, fonds } = await fondsDerListe(liste, als);
      const soll = erwartung[liste];
      if (soll === 403) expect(status, liste).toBe(403);
      else expect({ liste, status, fonds }).toEqual({ liste, status: 200, fonds: soll });
    }
  });

  it("ein fremder Fonds im Filter wird abgelehnt, der eigene liefert nur ihn", async () => {
    expect((await holen(`/valuations?fundId=${F2}`, portfolioEins)).status).toBe(403);
    expect((await holen(`/metrics/metric-requests?fundId=${F1}`, gemischt)).status).toBe(403);
    expect((await holen(`/reports?fundId=${F1}&limit=10`, gemischt)).status).toBe(403);
    expect((await holen(`/reporting-runs?fundId=${F1}&limit=10`, meldewesenZwei)).status).toBe(403);
    const eigen = await json(await holen(`/valuations?fundId=${F1}`, portfolioEins));
    expect(new Set(eigen.data.map((z: { fundId: string }) => z.fundId))).toEqual(new Set([F1]));
  });

  it("Bewertungen je Fonds und Stichtag mit Zählern; Freigaben nur aus sichtbaren Fonds und nie für die eigene Bearbeitung", async () => {
    const d = await json(await holen("/valuations", portfolioEins));
    expect(d.data).toEqual([
      { fundId: F1, fundName: "Querfonds Eins", shortName: "QF1", asOf: "2026-06-30", count: 1, drafts: 1, approved: 0 },
      { fundId: F1, fundName: "Querfonds Eins", shortName: "QF1", asOf: "2025-12-31", count: 1, drafts: 0, approved: 1 },
    ]);
    expect(d.nextCursor).toBeNull();
    expect(d.pendingValuations.map((p: { fundId: string }) => p.fundId)).toEqual([F1]);
    // Wer nur betrachtet, darf nicht freigeben: keine wartenden Freigaben, die Liste bleibt sichtbar.
    const betrachter = await json(await holen("/valuations", gemischt));
    expect(betrachter.pendingValuations).toEqual([]);
    const offen = await json(await holen("/valuations?status=open"));
    expect(offen.data.map((z: { fundId: string; asOf: string }) => [z.fundId, z.asOf])).toEqual([[F1, "2026-06-30"], [F2, "2026-06-30"]]);
  });

  it("ein eigener Entwurf wartet nicht auf die eigene Freigabe (vier Augen)", async () => {
    const vorher = await json(await holen("/valuations"));
    expect(vorher.pendingValuations.map((p: { fundId: string }) => p.fundId).sort()).toEqual([F1, F2]);
    // Den Entwurf im zweiten Fonds hat jetzt die anmeldende Person selbst angelegt: Er erscheint nicht mehr unter ihren Freigaben.
    const ich = await legePersonAn(db, ADMIN);
    await db.execute(sql`UPDATE bewertung SET erstellt_von = ${ich} WHERE status = 'entwurf' AND beteiligung_id IN (SELECT id FROM beteiligung WHERE fonds_id = ${F2})`);
    const nachher = await json(await holen("/valuations"));
    expect(nachher.pendingValuations.map((p: { fundId: string }) => p.fundId)).toEqual([F1]);
    await db.execute(sql`UPDATE bewertung SET erstellt_von = 'jemand-anderes' WHERE status = 'entwurf'`);
  });
});

describe("Seitenweise Listen", () => {
  /** Lädt alle Seiten mit `limit=1` und gibt die Schlüssel der Zeilen in Reihenfolge zurück. */
  async function alleSeiten(pfad: string, schluessel: (z: Record<string, string>) => string) {
    const gesammelt: string[] = [];
    let cursor: string | null = null;
    for (let runde = 0; runde < 20; runde++) {
      const trenner = pfad.includes("?") ? "&" : "?";
      const antwort = await holen(`${pfad}${trenner}limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      expect(antwort.status).toBe(200);
      const d = await json(antwort);
      expect(d.data.length).toBeLessThanOrEqual(1);
      gesammelt.push(...d.data.map(schluessel));
      cursor = d.nextCursor;
      if (!cursor) return gesammelt;
    }
    throw new Error("Zu viele Seiten");
  }

  it.each<[string, string, (z: Record<string, string>) => string]>([
    ["Bewertungen", "/valuations", (z) => `${z.fundId}/${z.asOf}`],
    ["Kennzahlenabfragen", "/metrics/metric-requests", (z) => z.id!],
    ["Berichte", "/reports", (z) => z.id!],
    ["Meldeläufe", "/reporting-runs", (z) => z.id!],
  ])("%s: jede Zeile genau einmal, in derselben Reihenfolge wie ohne Seiten", async (_name, pfad, schluessel) => {
    const ganz = await json(await holen(pfad.includes("valuations") || pfad.includes("metric-requests") ? `${pfad}?limit=200` : pfad));
    const erwartet = (ganz.data as Record<string, string>[]).map(schluessel);
    expect(erwartet.length).toBeGreaterThan(1);
    expect(await alleSeiten(pfad, schluessel)).toEqual(erwartet);
  });

  it("ein ungültiger Cursor ist ein Eingabefehler", async () => {
    expect((await holen("/valuations?cursor=kaputt")).status).toBe(400);
    expect((await holen("/reports?limit=1&cursor=kaputt")).status).toBe(400);
    // Formal gültiges Base64 mit falschen Sortierwerten (kein Datum, keine Kennung) erreicht die Datenbank nicht.
    const falsch = (werte: string[]) => encodeURIComponent(Buffer.from(JSON.stringify(werte)).toString("base64url"));
    expect((await holen(`/valuations?cursor=${falsch(["gestern", "A", "x"])}`)).status).toBe(400);
    expect((await holen(`/metrics/metric-requests?cursor=${falsch(["2026-01-01", "A", "keine-uuid"])}`)).status).toBe(400);
    expect((await holen(`/reports?limit=1&cursor=${falsch(["irgendwann", F1])}`)).status).toBe(400);
    expect((await holen(`/reporting-runs?limit=1&cursor=${falsch(["2026-01-01", "2026-01-01 10:00:00+00", "x"])}`)).status).toBe(400);
  });

  it("ohne limit liefern Berichte und Meldeläufe wie bisher alle Zeilen ohne Cursor", async () => {
    const d = await json(await holen("/reports"));
    expect(d.data).toHaveLength(2);
    expect(d).not.toHaveProperty("nextCursor");
  });
});
