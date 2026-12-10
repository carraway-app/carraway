import { sql } from "drizzle-orm";
import * as s from "@carraway/db";
import { person, type Testperson, type TestApp } from "./hilfen-auth";
import { json, leeren } from "./hilfen";
import { legeHauptinstrumentAn } from "../instrumente/hauptinstrument";
import { fondsAnApi, fondsVonApi } from "../fonds-vertrag";
import { insEnglische } from "../buchhaltung/abbildung";
import { fondsFixturePfad, fondsFixtureVonApi } from "./fonds-fixtures";
import { vorgaengeEinfuegen } from "./instrument-hilfen";

/** Gemeinsame Bausteine der Etappe-4-Tests: Grundbestand, Aufrufe mit angemeldeter Person, Zähler. Alle Daten sind erfunden. */

export const ID = {
  fonds: "00000000-0000-4000-8000-0000000000f1",
  anderer: "00000000-0000-4000-8000-0000000000f2",
  orgA: "00000000-0000-4000-8000-00000000000a",
  orgB: "00000000-0000-4000-8000-00000000000b",
  orgC: "00000000-0000-4000-8000-00000000000c",
  eigen: "00000000-0000-4000-8000-0000000000b1",
  darlehen: "00000000-0000-4000-8000-0000000000b2",
  wandel: "00000000-0000-4000-8000-0000000000b3",
  darlehen2: "00000000-0000-4000-8000-0000000000b4",
};

type Db = ReturnType<typeof s.erstelleDb>["db"];

/** Wer handelt: eine Testperson oder ein Kürzel (`"a"`, `"b"`), das eine eigene Person mit Verwaltung aller Fonds ergibt. */
export type Akteurin = Testperson | string;
const alsPerson = (als: Akteurin): Testperson => (typeof als === "string" ? person(als, { globalVerwalter: true }) : als);

type Senden = (pfad: string, koerper?: unknown, als?: Akteurin) => Promise<Response>;
export type Kapitalentwurf = { id: string; fundId: string; status: string; resultId: string | null; approvalsRequired: 1 | 2; amount: string | null; valueDate: string; [feld: string]: unknown };
const FREIGEBER: Akteurin[] = ["person-freigabe-a", "person-freigabe-b"];

/** Gibt einen Entwurf (englische Antwort der API) mit allen geforderten Freigaben frei; liefert Entwurf und Buchung der letzten Freigabe. */
async function gibFrei(post: Senden, start: Kapitalentwurf, freigeber = FREIGEBER) {
  let entwurf = start;
  let buchung: unknown = null;
  for (let i = 0; i < entwurf.approvalsRequired && entwurf.status === "draft"; i++) {
    const freigabe = await post(`/funds/${entwurf.fundId}/capital-drafts/${entwurf.id}/approve`, undefined, freigeber[i]);
    if (freigabe.status !== 201) throw new Error(`Freigabe gescheitert: ${freigabe.status} ${await freigabe.text()}`);
    const daten = await freigabe.json() as { draft: Kapitalentwurf; posting: unknown };
    entwurf = daten.draft as Kapitalentwurf;
    buchung = daten.posting;
  }
  return { entwurf, buchung };
}

/**
 * Kapitalbuchungen entstehen als Entwurf (Issue #611). Gibt den Entwurf aus der Antwort mit allen geforderten Freigaben frei
 * (eigene Personen, nicht die erfassende) und liefert ihn nach der letzten Freigabe, mit `resultId` der gebuchten Zeile.
 */
export async function gibKapitalentwurfFrei(post: Senden, antwort: Response, freigeber = FREIGEBER): Promise<Kapitalentwurf> {
  if (antwort.status !== 201) throw new Error(`Entwurf nicht angelegt: ${antwort.status} ${await antwort.text()}`);
  // Unter deutschen Fixture-Pfaden kommt die Antwort mit internen Namen zurück; die Abbildung lässt englische Namen unverändert.
  return (await gibFrei(post, fondsAnApi(await antwort.json() as Record<string, unknown>).draft as Kapitalentwurf, freigeber)).entwurf;
}

/** Erfasst eine Kapitalbuchung und gibt sie gleich frei (für Tests, die die Buchung voraussetzen). */
export async function bucheKapital(post: Senden, pfad: string, koerper: unknown, als?: Akteurin): Promise<Kapitalentwurf> {
  return gibKapitalentwurfFrei(post, await post(pfad, koerper, als));
}

/**
 * Aufrufe mit angemeldeter Person. Mit `kapitalSofortFreigeben` gibt `post` jeden angelegten Entwurf einer Kapitalbuchung gleich mit zwei
 * weiteren Personen frei und antwortet wie die Buchungsroute vor Issue #611 (für Tests, die die Buchung voraussetzen und nicht den
 * Freigabeweg prüfen; diesen prüft `kapitalentwurf.test.ts`).
 */
export function aufrufe(app: TestApp, optionen: { kapitalSofortFreigeben?: boolean } = {}) {
  const senden = (methode: string) => async (pfad: string, koerper?: unknown, als?: Akteurin) =>
    app.request(pfad, {
      method: methode,
      headers: { "content-type": "application/json" },
      body: koerper === undefined ? undefined : JSON.stringify(koerper),
      ...(als ? { als: alsPerson(als) } : {}),
    });
  const post = senden("POST");
  const postMitFreigabe: Senden = async (pfad, koerper, als) => {
    const antwort = await post(pfad, koerper, als);
    if (antwort.status !== 201 || /\/capital-drafts\//.test(pfad)) return antwort;
    const daten = await antwort.clone().json() as Record<string, unknown>;
    const englisch = fondsAnApi(daten) as Record<string, unknown>;
    const entwurf = englisch.draft as Kapitalentwurf | undefined;
    if (!entwurf || typeof entwurf !== "object" || !("approvalsRequired" in entwurf)) return antwort;
    const { buchung } = await gibFrei(post, entwurf);
    const ergebnis = englisch.kind === "fund_posting"
      ? { kind: "fund_posting", movement: insEnglische(fondsVonApi(buchung) as Record<string, unknown>) }
      : fondsFixturePfad(pfad).fonds ? fondsFixtureVonApi(buchung) : buchung;
    return new Response(JSON.stringify(ergebnis), { status: 201, headers: { "content-type": "application/json" } });
  };
  return { get: async (pfad: string, als?: Akteurin) => app.request(pfad, als ? { als: alsPerson(als) } : {}), post: optionen.kapitalSofortFreigeben ? postMitFreigabe : post, put: senden("PUT"), patch: senden("PATCH"), delete: senden("DELETE") };
}

/** Erfundene Bankverbindung für Fonds in Tests (Mitteilungen zu Abrufen verlangen sie, Issue #612). Beispiel-IBAN mit gültiger Prüfziffer. */
export const BANKVERBINDUNG = { bankKontoinhaber: "Testfonds GmbH & Co. KG", bankName: "Beispielbank", bankIban: "DE89370400440532013000", bankBic: "COBADEFFXXX" };

export async function grundbestand(db: Db) {
  await leeren(db);
  await db.insert(s.organisation).values([
    { id: ID.orgA, name: "Alpha Beispiel", art: "unternehmen", sektor: "Software" },
    { id: ID.orgB, name: "Beta Beispiel", art: "unternehmen", sektor: "Energie" },
    { id: ID.orgC, name: "Gamma Beispiel", art: "unternehmen", sektor: "Medizin" },
  ]);
  await db.insert(s.fonds).values([
    { id: ID.fonds, name: "Testfonds Eins", kurzname: "TF1", vintage: 2024, zeichnungskapital: "10000000.00", ...BANKVERBINDUNG },
    { id: ID.anderer, name: "Testfonds Zwei", kurzname: "TF2", vintage: 2024, zeichnungskapital: "10000000.00", ...BANKVERBINDUNG },
  ]);
  const beteiligungen = await db
    .insert(s.beteiligung)
    .values([
      { id: ID.eigen, fondsId: ID.fonds, organisationId: ID.orgA, instrument: "offene_beteiligung", erstinvestment: "2025-01-01" },
      { id: ID.darlehen, fondsId: ID.fonds, organisationId: ID.orgB, instrument: "darlehen", erstinvestment: "2025-01-01" },
      { id: ID.wandel, fondsId: ID.fonds, organisationId: ID.orgC, instrument: "wandeldarlehen", erstinvestment: "2025-01-01" },
    ])
    .returning();
  // Wie in der Anwendung hat jede Beteiligung von Anfang an ihr Instrument (Zinsen und Wandlung lesen es, nicht die Spiegelspalte der Beteiligung).
  for (const b of beteiligungen) await legeHauptinstrumentAn(db, b);
  await db.execute(sql`DELETE FROM snapshot_auftrag`);
}

/** Zusage und Auszahlung direkt in der Datenbank (ohne Aufruf der API), `erfasstAm` bleibt der aktuelle Zeitpunkt. */
export async function vorgaengeAnlegen(db: Db, zeilen: Omit<typeof s.vorgang.$inferInsert, "instrumentId">[]) {
  await vorgaengeEinfuegen(db, zeilen);
}

export const anzahl = async (db: Db, tabelle: string, bedingung = "true") =>
  Number((await db.execute(sql.raw(`SELECT count(*)::int AS n FROM "${tabelle}" WHERE ${bedingung}`))).rows[0]?.n);

export const protokollZeilen = async (db: Db, tabelle: string, aktion?: string) =>
  (
    await db.execute(
      sql`SELECT akteur, akteur_name, aktion, tabelle, datensatz_id, vorher, nachher FROM aenderung WHERE tabelle = ${tabelle} ${aktion ? sql`AND aktion = ${aktion}` : sql``} ORDER BY am, id`,
    )
  ).rows as { akteur: string; akteur_name: string | null; aktion: string; tabelle: string; datensatz_id: string; vorher: unknown; nachher: unknown }[];

export const auftraege = async (db: Db) => anzahl(db, "snapshot_auftrag");
export const leereAuftraege = (db: Db) => db.execute(sql`DELETE FROM snapshot_auftrag`);

export { json };
