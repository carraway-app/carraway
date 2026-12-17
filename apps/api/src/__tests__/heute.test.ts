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
    const summe = h.quelle("valuations").reduce((n, z) => n + (z.count ?? 0), 0);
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
