import { afterAll, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@carraway/db";
import { BEREICHE } from "../rechte/bereiche";
import { berechneFondsUebersicht } from "../kennzahlen/fonds";
import { ladeZeitlinie } from "../kennzahlen/zeitlinie";
import { leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";
import { aufrufe, grundbestand, ID, json } from "./hilfen-instrumente";

const { db, pool } = oeffneTestdb();
const { get, post } = aufrufe(erstelleTestApp(db));
const f = ID.fonds;

async function bewertung(beteiligungId: string, stichtag: string, wert: string, mehr: Partial<typeof s.bewertung.$inferInsert> = {}) {
  await db.insert(s.bewertung).values({ beteiligungId, stichtag, wert, methode: "letzte_runde", status: "freigegeben", freigegebenAm: new Date(`${stichtag}T12:00:00Z`), ...mehr });
}
const buche = (id: string, art: string, datum: string, betrag: string) => post(`/investments/${id}/transactions`, { type: art, valueDate: datum, amount: betrag });

beforeEach(async () => {
  await grundbestand(db);
});
afterAll(async () => { await leeren(db); await pool.end(); });

/** Bewertungen mit Ersetzung, Teilverkauf, Vollausstieg, Abschreibung. */
async function geschichte() {
  for (const art of ["commitment", "disbursement"]) await buche(ID.eigen, art, "2025-01-02", "1000");
  await bewertung(ID.eigen, "2025-03-31", "1000.00");
  await bewertung(ID.eigen, "2025-06-30", "1500.00", { status: "ersetzt", ersetztAm: new Date("2025-08-01T00:00:00Z") });
  await bewertung(ID.eigen, "2025-06-30", "1400.00", { freigegebenAm: new Date("2025-08-01T00:00:00Z") });
  await bewertung(ID.eigen, "2025-09-30", "2000.00");
}

async function vergleiche(stand?: string) {
  const { punkte } = await ladeZeitlinie(db, f, "2025-12-31", stand, true);
  expect(punkte.length).toBeGreaterThan(0);
  for (const punkt of punkte) {
    const u = await berechneFondsUebersicht(db, f, punkt.stichtag, stand);
    expect([punkt.stichtag, punkt.portfoliowert]).toEqual([punkt.stichtag, u.portfoliowert]);
  }
  return punkte;
}

it("jeder Punkt stimmt mit dem Portfoliowert der Übersicht zum selben Stichtag überein, auch mit Teilverkauf, Ersetzung und Wissensstand", async () => {
  await geschichte();
  const verkauft = await post(`/beteiligungen/${ID.eigen}/verkauf`, { datum: "2025-10-15", kaufpreis: "700.00", anteilVerkauft: 0.5 }, "bearbeiter");
  expect(verkauft.status).toBe(201);
  const punkte = await vergleiche();
  expect(punkte.at(-1)!.stichtag).toBe("2025-12-31");
  await vergleiche("2025-07-15T00:00:00Z");
});

it("nach einem vollen Ausstieg zählt nichts mehr", async () => {
  await geschichte();
  const verkauft = await post(`/beteiligungen/${ID.eigen}/verkauf`, { datum: "2025-10-15", kaufpreis: "2100.00", anteilVerkauft: 1 }, "bearbeiter");
  expect(verkauft.status).toBe(201);
  const punkte = await vergleiche();
  expect(punkte.at(-1)!.portfoliowert).toBe("0.00");
  const { ereignisse } = await ladeZeitlinie(db, f, "2025-12-31", undefined, true);
  expect(ereignisse.map((e) => e.kategorie)).toContain("exit");
  expect(ereignisse.filter((e) => e.kategorie === "value_change").map((e) => e.betrag)).toEqual(["1400.00", "2000.00"]);
});

it("eine Insolvenz steht als Abschreibung in der Zeitlinie, die Punkte folgen weiter der Übersicht", async () => {
  await geschichte();
  expect((await post(`/beteiligungen/${ID.eigen}/insolvenz`, { datum: "2025-10-15" }, "bearbeiter")).status).toBe(200);
  await vergleiche();
  const { ereignisse } = await ladeZeitlinie(db, f, "2025-12-31", undefined, true);
  expect(ereignisse).toContainEqual(expect.objectContaining({ kategorie: "write_off", datum: "2025-10-15" }));
});

it("zeigt nur Runden in der Haltedauer, mit ihrer Bezeichnung", async () => {
  await geschichte();
  const [b] = await db.select().from(s.beteiligung).where(eq(s.beteiligung.id, ID.eigen));
  const runde = (bezeichnung: string, datum: string) => ({ organisationId: b!.organisationId, bezeichnung, datum, status: "abgeschlossen" as const, preMoney: "1000000.00", postMoney: "1200000.00", preisJeAnteil: "10", anteileGesamtNach: "100000" });
  await db.insert(s.finanzierungsrunde).values([runde("Vor dem Einstieg", "2024-12-01"), runde("Serie A", "2025-05-01"), runde("Nach dem Ausstieg", "2025-11-30")]);
  expect((await post(`/beteiligungen/${ID.eigen}/verkauf`, { datum: "2025-10-15", kaufpreis: "2100.00", anteilVerkauft: 1 }, "bearbeiter")).status).toBe(201);
  const { ereignisse } = await ladeZeitlinie(db, f, "2025-12-31", undefined, true);
  expect(ereignisse.filter((e) => e.kategorie === "round").map((e) => e.rundenname)).toEqual(["Serie A"]);
});

it("die Zahl der Abfragen hängt nicht von der Zahl der Quartale ab", async () => {
  await geschichte();
  const zaehle = async (stichtag: string) => {
    let anzahl = 0;
    const tx = { execute: (frage: Parameters<typeof db.execute>[0]) => { anzahl += 1; return db.execute(frage); } };
    const { punkte } = await ladeZeitlinie(tx as never, f, stichtag, undefined, true);
    return [punkte.length, anzahl] as const;
  };
  const kurz = await zaehle("2025-03-31");
  const lang = await zaehle("2030-12-31");
  expect(lang[0]).toBeGreaterThan(kurz[0] + 10);
  expect(lang[1]).toBe(kurz[1]);
});

it("Route: letzter Punkt wie die Übersicht, Kapitalabrufe nur mit dem Bereich Finanzen", async () => {
  await geschichte();
  await db.insert(s.fondsBewegung).values({ fondsId: f, valuta: "2025-02-01", art: "abruf", betrag: "500.00" });
  const uebersicht = await json(await get(`/funds/${f}/overview?asOf=2025-12-31`));
  const antwort = await get(`/funds/${f}/timeline?asOf=2025-12-31`);
  expect(antwort.status).toBe(200);
  const zeitlinie = await json(antwort);
  expect(zeitlinie.punkte.at(-1)).toMatchObject({ stichtag: "2025-12-31", portfoliowert: uebersicht.portfoliowert });
  expect(zeitlinie.mitKapital).toBe(true);
  expect(zeitlinie.ereignisse.map((e: { kategorie: string }) => e.kategorie)).toEqual(expect.arrayContaining(["entry", "capital_call", "value_change"]));
});

it("Route: ohne Bereich Finanzen lässt der Server Abrufe und Ausschüttungen weg", async () => {
  await geschichte();
  await db.insert(s.fondsBewegung).values({ fondsId: f, valuta: "2025-02-01", art: "abruf", betrag: "500.00" });
  const leser = person("ohne-finanzen", { rollen: { [f]: "betrachter" } });
  const personId = await legePersonAn(db, leser);
  const [rolle] = await db.insert(s.rechterolle).values({ name: "Ohne Finanzen", bereiche: BEREICHE.filter((b) => b !== "finanzen") }).returning();
  const [gruppe] = await db.insert(s.nutzergruppe).values({ name: "Fonds ohne Finanzen", stufe: "betrachter", fondsBeschraenkt: true }).returning();
  await db.insert(s.nutzergruppeRolle).values({ gruppeId: gruppe!.id, rolleId: rolle!.id });
  await db.insert(s.nutzergruppeFonds).values({ gruppeId: gruppe!.id, fondsId: f });
  await db.insert(s.nutzergruppeMitglied).values({ gruppeId: gruppe!.id, benutzerId: personId });
  const zeitlinie = await json(await get(`/funds/${f}/timeline?asOf=2025-12-31`, leser));
  expect(zeitlinie.mitKapital).toBe(false);
  expect(zeitlinie.ereignisse.map((e: { kategorie: string }) => e.kategorie)).not.toContain("capital_call");
});
