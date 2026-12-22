import { and, asc, desc, eq, inArray, isNotNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { FRIST_SCHRITTE, fristenImQuartal, type FristSchritt } from "@carraway/rechenkern";
import { Hono, type Context } from "hono";
import { validator } from "hono/validator";
import { bericht, beteiligung, bewertung, fonds, kennzahlAbfrage, kennzahlAbfragePlan, meldeAktivierung, meldeLauf, organisation, type Db, type FondsRolle } from "@carraway/db";
import { aktuellerAkteur, hatRolle, sichtbareFonds, type Akteur } from "../anmeldung/akteur";
import { Fachfehler } from "../fehler";
import { createHash } from "node:crypto";
import { gibBewertungFrei } from "../instrumente/bewertung";
import { ladeVorwerte, type Vorwert } from "../instrumente/vorwert";
import { sperreBeteiligung } from "../instrumente/zustand";
import { portfolioEnumAnApi } from "../portfolio-vertrag";
import { bestaetigeAbfrage, legeKennzahlAbfrageAn, neuesToken, TAGE_MS } from "./kennzahlen";
import { kennzahlEmpfaenger } from "../mail/benachrichtigung";
import { legeLaufAn } from "../melde/anlegen";
import { hatBereich, type Bereich } from "../rechte/bereiche";
import { fehlerAntwort } from "../fehler";
import { heute, schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";

/**
 * Quartal (Entscheidung 533): je Fonds und in Summe, wie weit die Stufen des Quartalsabschlusses zum Stichtag sind. Die Seite liest nur; jede Zahl
 * zählt mit denselben Bedingungen wie die Liste, auf die sie verweist (Stichtag `asOf` und Status): Abfragen und Werte wie `/metric-requests`, Bewertungen
 * wie `/valuations`, Berichte wie `/reports`, Meldungen wie `/filings`. Eine Stufe fehlt an einem Fonds, wenn die Person dort den Bereich nicht hat.
 */

export type QuartalStufe = "requests" | "valuations" | "reports" | "filings";

/** Zähler einer Stufe nach Status (öffentliche Statuswerte wie im Filter der Liste der Fachseite). */
export type QuartalZaehler = Record<string, number>;

/** Öffentliche Namen der Schritte mit Frist. */
const FRIST_API: Record<FristSchritt, "data" | "valuation" | "approval" | "filing"> = { daten: "data", bewertung: "valuation", freigabe: "approval", meldung: "filing" };

export interface QuartalFrist {
  step: (typeof FRIST_API)[FristSchritt];
  dueOn: string;
  /** Tage bis zur Fälligkeit ab heute; negativ, wenn überfällig. */
  daysLeft: number;
  /** Erledigt nach den Zählern der Stufe; `null`, wenn die Person die Stufe an diesem Fonds nicht sieht. */
  done: boolean | null;
}

export interface QuartalFonds {
  fundId: string;
  fundName: string;
  shortName: string | null;
  /** Nur Stufen, deren Bereich die Person an diesem Fonds hat. */
  stages: Partial<Record<QuartalStufe, QuartalZaehler>>;
  /** Beteiligungen mit Einstieg bis zum Stichtag, die nicht ausgestiegen sind; fehlt ohne Sicht auf die Bewertungen des Fonds. */
  companies?: number;
  /** Fristen des Fonds für dieses Quartal (Issue #683); leer ohne eingestellte Fristen. */
  deadlines: QuartalFrist[];
}

/**
 * Erledigt-Stand eines Schritts aus den Zählern (Näherung, keine eigene Ablage): Daten, wenn keine Abfrage mehr offen ist und mindestens eine eingereicht
 * oder bestätigt wurde; Bewertung, wenn es Bewertungen gibt; Freigabe, wenn alle Bewertungen freigegeben sind; Meldung, wenn alle Meldeläufe freigegeben sind.
 * Ein späterer erledigter Schritt erledigt die früheren mit (Werte ohne Abfrage, zum Beispiel von Hand erfasst, und dennoch freigegebene Bewertungen).
 */
function fristErledigt(schritt: FristSchritt, stufen: QuartalFonds["stages"]): boolean | null {
  const z = stufen[schritt === "daten" ? "requests" : schritt === "meldung" ? "filings" : "valuations"];
  if (!z) return null;
  const n = (k: string) => z[k] ?? 0;
  switch (schritt) {
    case "daten": return n("open") === 0 && n("submitted") + n("confirmed") > 0;
    case "bewertung": return n("draft") + n("approved") > 0;
    case "freigabe": return n("draft") === 0 && n("approved") > 0;
    case "meldung": return n("draft") + n("reviewed") === 0 && n("approved") > 0;
  }
}

export function fristenErledigt(stufen: QuartalFonds["stages"]): Record<FristSchritt, boolean | null> {
  const stand = {} as Record<FristSchritt, boolean | null>;
  let spaeter = false;
  for (const schritt of [...FRIST_SCHRITTE].reverse()) {
    const eigen = fristErledigt(schritt, stufen);
    stand[schritt] = eigen === true || spaeter ? true : eigen;
    spaeter ||= stand[schritt] === true;
  }
  return stand;
}

const STUFEN: Record<QuartalStufe, { bereich: Bereich; status: readonly string[] }> = {
  requests: { bereich: "kennzahlen", status: ["offen", "eingereicht", "bestaetigt", "widerrufen"] },
  valuations: { bereich: "portfolio", status: ["entwurf", "freigegeben"] },
  reports: { bereich: "berichte", status: ["entwurf", "geprueft", "freigegeben"] },
  filings: { bereich: "meldewesen", status: ["entwurf", "geprueft", "freigegeben"] },
};

/** Letztes Quartalsende am oder vor dem Datum. */
export function letztesQuartalsende(datum: string): string {
  const [j, m, t] = datum.split("-").map(Number) as [number, number, number];
  const enden: [number, number][] = [[3, 31], [6, 30], [9, 30], [12, 31]];
  for (let i = enden.length - 1; i >= 0; i--) {
    const [em, et] = enden[i]!;
    if (m > em || (m === em && t >= et)) return `${j}-${String(em).padStart(2, "0")}-${et}`;
  }
  return `${j - 1}-12-31`;
}

/** Öffentliche Namen der Statuswerte (wie in den Listen der Schnittstelle). */
const STATUS_API: Record<string, string> = { offen: "open", eingereicht: "submitted", bestaetigt: "confirmed", widerrufen: "revoked", entwurf: "draft", geprueft: "reviewed", freigegeben: "approved" };

const QUARTALSENDE = /^\d{4}-(03-31|06-30|09-30|12-31)$/;

function fondsMitBereich(akteur: Akteur, bereich: Bereich): string[] | "alle" {
  if (!hatBereich(akteur, bereich)) return [];
  return sichtbareFonds(akteur, "betrachter", bereich);
}
const imFonds = (ids: string[] | "alle", spalte: Parameters<typeof inArray>[0]): SQL | undefined => (ids === "alle" ? undefined : ids.length ? inArray(spalte, ids) : sql`false`);

type Zeile = { fondsId: string; status: string; anzahl: number };

async function zaehle(tx: Tx, stufe: QuartalStufe, ids: string[] | "alle", stichtag: string): Promise<Zeile[]> {
  if (ids !== "alle" && ids.length === 0) return [];
  const anzahl = sql<number>`count(*)::int`;
  switch (stufe) {
    case "requests":
      return tx.select({ fondsId: beteiligung.fondsId, status: sql<string>`${kennzahlAbfrage.status}::text`, anzahl }).from(kennzahlAbfrage)
        .innerJoin(beteiligung, eq(beteiligung.id, kennzahlAbfrage.beteiligungId))
        .where(and(eq(kennzahlAbfrage.periodeEnde, stichtag), imFonds(ids, beteiligung.fondsId)))
        .groupBy(beteiligung.fondsId, kennzahlAbfrage.status);
    case "valuations":
      return tx.select({ fondsId: beteiligung.fondsId, status: sql<string>`${bewertung.status}::text`, anzahl }).from(bewertung)
        .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
        .where(and(eq(bewertung.stichtag, stichtag), inArray(bewertung.status, ["entwurf", "freigegeben"]), imFonds(ids, beteiligung.fondsId)))
        .groupBy(beteiligung.fondsId, bewertung.status);
    case "reports":
      return (await tx.select({ fondsId: bericht.fondsId, status: sql<string>`${bericht.status}::text`, anzahl }).from(bericht)
        .where(and(eq(bericht.stichtag, stichtag), sql`${bericht.fondsId} is not null`, imFonds(ids, bericht.fondsId)))
        .groupBy(bericht.fondsId, bericht.status)) as Zeile[];
    case "filings":
      return tx.select({ fondsId: meldeLauf.fondsId, status: sql<string>`${meldeLauf.status}::text`, anzahl }).from(meldeLauf)
        .where(and(eq(meldeLauf.periodeEnde, stichtag), imFonds(ids, meldeLauf.fondsId)))
        .groupBy(meldeLauf.fondsId, meldeLauf.status);
  }
}

export async function ladeQuartal(tx: Tx, c: Context, stichtag: string) {
  const akteur = aktuellerAkteur(c);
  const sichtbar = new Map<QuartalStufe, string[] | "alle">();
  for (const stufe of Object.keys(STUFEN) as QuartalStufe[]) sichtbar.set(stufe, fondsMitBereich(akteur, STUFEN[stufe].bereich));
  const alleIds = [...sichtbar.values()];
  const offen = alleIds.some((v) => v === "alle");
  const ids = offen ? undefined : [...new Set(alleIds.flatMap((v) => (v === "alle" ? [] : v)))];
  if (ids && ids.length === 0) return { asOf: stichtag, funds: [] as QuartalFonds[], total: {} as QuartalFonds["stages"] };
  const fondsZeilen = await tx.select({ id: fonds.id, name: fonds.name, kurzname: fonds.kurzname, fristen: fonds.quartalsfristen }).from(fonds)
    .where(ids ? inArray(fonds.id, ids) : undefined).orderBy(asc(fonds.name), asc(fonds.id));
  const daten = new Map<QuartalFonds["fundId"], QuartalFonds>(fondsZeilen.map((f) => [f.id, { fundId: f.id, fundName: f.name, shortName: f.kurzname, stages: {}, deadlines: [] }]));
  const total: QuartalFonds["stages"] = {};
  for (const stufe of Object.keys(STUFEN) as QuartalStufe[]) {
    const fuer = sichtbar.get(stufe)!;
    const leer = () => Object.fromEntries(STUFEN[stufe].status.map((s) => [STATUS_API[s]!, 0])) as QuartalZaehler;
    let beteiligt = false;
    for (const f of daten.values()) {
      if (fuer === "alle" || fuer.includes(f.fundId)) {
        f.stages[stufe] = leer();
        beteiligt = true;
      }
    }
    if (!beteiligt) continue;
    total[stufe] = leer();
    // Zähler zunächst in Maps führen und am Ende in die vorhandenen Objekte schreiben (keine Zuweisung mit berechnetem Schlüssel).
    const summen = new Map<QuartalZaehler, Map<string, number>>();
    const addiere = (zaehler: QuartalZaehler, status: string, n: number) => {
      const je = summen.get(zaehler) ?? new Map<string, number>();
      je.set(status, (je.get(status) ?? 0) + n);
      summen.set(zaehler, je);
    };
    for (const z of await zaehle(tx, stufe, fuer, stichtag)) {
      const ziel = daten.get(z.fondsId)?.stages[stufe];
      const status = STATUS_API[z.status];
      if (!ziel || !status || !(status in ziel)) continue;
      addiere(ziel, status, z.anzahl);
      addiere(total[stufe]!, status, z.anzahl);
    }
    for (const [zaehler, je] of summen) {
      Object.assign(zaehler, Object.fromEntries(Object.entries(zaehler).map(([status, alt]) => [status, alt + (je.get(status) ?? 0)])));
    }
  }
  // Eine Abfrage für alle Fonds: Einstieg bis zum Stichtag und heute nicht ausgestiegen. Die Zahl dient der Vorauswahl der Seite.
  const bestand = new Map((await tx.select({ fondsId: beteiligung.fondsId, anzahl: sql<number>`count(*)::int` }).from(beteiligung)
    .where(and(lte(beteiligung.erstinvestment, stichtag), ne(beteiligung.status, "exit"), ids ? inArray(beteiligung.fondsId, ids) : undefined))
    .groupBy(beteiligung.fondsId)).map((z) => [z.fondsId, z.anzahl]));
  const heuteIso = heute();
  for (const f of fondsZeilen) {
    const ziel = daten.get(f.id)!;
    if (ziel.stages.valuations) ziel.companies = bestand.get(f.id) ?? 0;
    const erledigt = fristenErledigt(ziel.stages);
    ziel.deadlines = fristenImQuartal(stichtag, f.fristen, heuteIso).map((x) => ({ step: FRIST_API[x.schritt], dueOn: x.faelligAm, daysLeft: x.tage, done: erledigt[x.schritt] }));
  }
  return { asOf: stichtag, funds: [...daten.values()].filter((f) => Object.keys(f.stages).length > 0), total };
}

// Sammelaktionen je Stufe (Entscheidung 536) --------------------------------------------------------------------------------

/** Ergebnis je Datensatz: erledigt, teilweise (erste von zwei Freigaben) oder übersprungen mit dem Fehlercode der Einzelaktion. */
export interface SammelErgebnis {
  id: string;
  fundId: string;
  result: "done" | "partial" | "skipped";
  code: string | null;
}

/** Fonds, an denen die Person die Einzelaktion ausführen darf (gleiche Stufe und Bereich wie die Regel der Einzelaktion); API-Schlüssel nie bei Freigaben. */
async function fondsFuerAktion(tx: Tx, akteur: Akteur, rolle: FondsRolle, bereich: Bereich): Promise<string[]> {
  if (!hatBereich(akteur, bereich)) return [];
  const alle = await tx.select({ id: fonds.id }).from(fonds);
  return alle.map((f) => f.id).filter((id) => hatRolle(akteur, id, rolle, bereich));
}

/**
 * Führt die Einzelaktion je Datensatz in einer eigenen Transaktion aus (dieselbe Funktion wie auf der Fachseite, also dieselben Regeln einschließlich
 * Vier-Augen). Ein Fehler eines Datensatzes hält die übrigen nicht auf; er erscheint als „übersprungen“ mit seinem Code.
 */
async function jeDatensatz(db: Db, c: Context, ziele: { id: string; fondsId: string }[], aktion: (tx: Tx, protokoll: Parameters<Parameters<typeof schreibe>[2]>[1], id: string) => Promise<"done" | "partial">) {
  const ergebnisse: SammelErgebnis[] = [];
  for (const z of ziele) {
    try {
      const result = await schreibe(db, c, (tx, protokoll) => aktion(tx, protokoll, z.id));
      ergebnisse.push({ id: z.id, fundId: z.fondsId, result, code: null });
    } catch (fehler) {
      if (!(fehler instanceof Fachfehler)) throw fehler;
      ergebnisse.push({ id: z.id, fundId: z.fondsId, result: "skipped", code: fehler.code });
    }
  }
  return { results: ergebnisse, done: ergebnisse.filter((e) => e.result === "done").length, partial: ergebnisse.filter((e) => e.result === "partial").length, skipped: ergebnisse.filter((e) => e.result === "skipped").length };
}

/** Stand einer Bewertung, so wie die Sammelfreigabe ihn zeigt: Ändert sich Wert, Methode, Begründung, Beleg, Bogen oder der bisherige Wert, ist er ein anderer. */
const revision = (b: typeof bewertung.$inferSelect, vorher: Vorwert | undefined) => createHash("sha256")
  .update(JSON.stringify([b.stichtag, b.wert, b.methode, b.begruendung, b.grundlage, b.bogen, vorher?.wert ?? null, vorher?.methode ?? null, vorher?.stichtag ?? null]))
  .digest("hex");

/** Fonds, in denen die Person Bewertungen freigeben darf. */
const freigabefonds = async (tx: Tx, akteur: Akteur) => (akteur.technisch ? [] : fondsFuerAktion(tx, akteur, "freigeber", "portfolio"));

/** Wartende Bewertungen zum Stichtag in diesen Fonds, in der Reihenfolge, in der die Sammelfreigabe sie abarbeitet. */
const wartendeBewertungen = (tx: Tx, stichtag: string, fondsIds: string[]) => tx
  .select({ b: bewertung, fondsId: beteiligung.fondsId, fonds: fonds.name, currency: fonds.waehrung, investmentId: beteiligung.id, organizationId: organisation.id, organization: organisation.name })
  .from(bewertung).innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId)).innerJoin(fonds, eq(fonds.id, beteiligung.fondsId))
  .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
  .where(and(eq(bewertung.stichtag, stichtag), eq(bewertung.status, "entwurf"), inArray(beteiligung.fondsId, fondsIds)))
  .orderBy(asc(beteiligung.fondsId), asc(bewertung.id));

/** Körper der Sammelfreigabe: `asOf` und, aus der Oberfläche, die angezeigten Bewertungen mit ihrem Stand. */
const freigabeKoerper = validator("json", (wert, c) => {
  const w = (wert ?? {}) as { asOf?: unknown; valuations?: unknown };
  const fehler = (feld: string, meldung: string) => fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld, code: "custom", meldung }]);
  if (typeof w.asOf !== "string" || !QUARTALSENDE.test(w.asOf)) return fehler("asOf", "Expected a quarter end");
  if (w.valuations === undefined) return { asOf: w.asOf };
  const liste = w.valuations;
  if (!Array.isArray(liste) || !liste.every((v: unknown) => typeof (v as { id?: unknown })?.id === "string" && typeof (v as { revision?: unknown }).revision === "string")) {
    return fehler("valuations", "Expected a list of id and revision");
  }
  return { asOf: w.asOf, valuations: liste as { id: string; revision: string }[] };
});

/** Körper der Sammelaktionen: `{ asOf }` mit einem Quartalsende (öffentlicher Name, keine Übersetzung nötig). */
const stichtagKoerper = validator("json", (wert, c) => {
  const asOf = (wert as { asOf?: unknown } | null)?.asOf;
  if (typeof asOf === "string" && QUARTALSENDE.test(asOf)) return { asOf };
  return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "asOf", code: "custom", meldung: "Expected a quarter end" }]);
});

const stichtagAbfrage = validator("query", (wert, c) => {
  const asOf = (wert as { asOf?: unknown }).asOf;
  if (typeof asOf === "string" && QUARTALSENDE.test(asOf)) return { asOf };
  return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "asOf", code: "custom", meldung: "Expected a quarter end" }]);
});

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** Körper von „Abfragen planen“: Quartalsende, Fälligkeit und Sprache für Beteiligungen ohne Plan oder frühere Abfrage. */
const abfragenKoerper = validator("json", (wert, c) => {
  const w = (wert ?? {}) as { asOf?: unknown; dueOn?: unknown; language?: unknown };
  const felder: { feld: string; code: string; meldung: string }[] = [];
  if (typeof w.asOf !== "string" || !QUARTALSENDE.test(w.asOf)) felder.push({ feld: "asOf", code: "custom", meldung: "Expected a quarter end" });
  if (typeof w.dueOn !== "string" || !DATUM.test(w.dueOn) || new Date(`${w.dueOn}T00:00:00Z`).toISOString().slice(0, 10) !== w.dueOn) felder.push({ feld: "dueOn", code: "custom", meldung: "Expected a date" });
  if (w.language !== undefined && w.language !== "de" && w.language !== "en") felder.push({ feld: "language", code: "custom", meldung: "Expected de or en" });
  if (felder.length) return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", felder);
  return { asOf: w.asOf as string, dueOn: w.dueOn as string, language: (w.language ?? "de") as "de" | "en" };
});

/** Körper von „Meldeläufe starten“: Quartalsende und Sprache der Läufe. */
const laufKoerper = validator("json", (wert, c) => {
  const w = (wert ?? {}) as { asOf?: unknown; language?: unknown };
  if (typeof w.asOf !== "string" || !QUARTALSENDE.test(w.asOf)) return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "asOf", code: "custom", meldung: "Expected a quarter end" }]);
  if (w.language !== undefined && w.language !== "de" && w.language !== "en") return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "language", code: "custom", meldung: "Expected de or en" }]);
  return { asOf: w.asOf, language: (w.language ?? "de") as "de" | "en" };
});

const quartalsbeginn = (ende: string) => `${ende.slice(0, 4)}-${String(Number(ende.slice(5, 7)) - 2).padStart(2, "0")}-01`;

/**
 * Zeitraum eines Meldelaufs zum Quartalsende nach Rhythmus der Definition: Quartal immer, Halbjahr zum 30.06. und 31.12., Jahr zum 31.12., Stichtag zum
 * Quartalsende. Ohne passenden Zeitraum `null` (die Definition ist in diesem Quartal nicht fällig).
 */
function laufZeitraum(rhythmus: string, stichtag: string): { jahr?: number; nummer?: number; stichtag?: string; kennung: string } | null {
  const jahr = Number(stichtag.slice(0, 4));
  const monat = Number(stichtag.slice(5, 7));
  switch (rhythmus) {
    case "quartal": return { jahr, nummer: monat / 3, kennung: `${jahr}-Q${monat / 3}` };
    case "halbjahr": return monat % 6 === 0 ? { jahr, nummer: monat / 6, kennung: `${jahr}-H${monat / 6}` } : null;
    case "jahr": return monat === 12 ? { jahr, kennung: String(jahr) } : null;
    case "stichtag": return { stichtag, kennung: stichtag };
    default: return null;
  }
}

export function quartalRouten(db: Db) {
  return new Hono()
    /** Liste vor der Sammelfreigabe: jede wartende Bewertung zum Stichtag mit bisherigem und neuem Wert und ihrem Stand (`revision`). */
    .get("/pending-valuations", stichtagAbfrage, async (c) => {
      const stichtag = c.req.valid("query").asOf;
      const akteur = aktuellerAkteur(c);
      const valuations = await lese(db, async (tx) => {
        const ids = await freigabefonds(tx, akteur);
        if (!ids.length) return [];
        const zeilen = await wartendeBewertungen(tx, stichtag, ids);
        const vorwerte = await ladeVorwerte(tx, zeilen.map((z) => z.b));
        return zeilen.map(({ b, fondsId, fonds: fundName, ...z }) => {
          const vorher = vorwerte.get(b.id);
          return {
            id: b.id, fundId: fondsId, fundName, ...z, value: b.wert, previousValue: vorher?.wert ?? null, previousAsOf: vorher?.stichtag ?? null,
            method: portfolioEnumAnApi(b.methode), justification: b.begruendung, policyVersion: b.bogen?.policyVersion ?? null,
            // Eigene Entwürfe überspringt die Sammelfreigabe (Vier-Augen); die Liste sagt das vorab.
            ownDraft: b.erstelltVon === akteur.id || b.entwurfUrheber.includes(akteur.id) || b.bogen?.referenceExceptionBy === akteur.id,
            revision: revision(b, vorher),
          };
        });
      });
      return c.json({ valuations }, 200);
    })
    /**
     * Sammelfreigabe der Bewertungen zum Stichtag: jeder offene Entwurf in Fonds, an denen die Person in Portfolio freigeben darf, über die Freigabe der
     * Einzelbewertung. Eigene oder selbst bearbeitete Entwürfe und eine zweite Freigabe derselben Person werden übersprungen (Vier-Augen).
     */
    .post("/approve-valuations", freigabeKoerper, async (c) => {
      const { asOf: stichtag, valuations } = c.req.valid("json");
      const akteur = aktuellerAkteur(c);
      const gesehen = valuations && new Map(valuations.map((v) => [v.id, v.revision]));
      const ziele = await lese(db, async (tx) => {
        const ids = await freigabefonds(tx, akteur);
        if (!ids.length) return [];
        if (!gesehen) return (await wartendeBewertungen(tx, stichtag, ids)).map((z) => ({ id: z.b.id, fondsId: z.fondsId }));
        // Nur die angezeigten: Was seitdem dazugekommen ist, läuft nicht mit; was nicht mehr wartet, meldet die Einzelaktion.
        if (!gesehen.size) return [];
        return tx.select({ id: bewertung.id, fondsId: beteiligung.fondsId }).from(bewertung).innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
          .where(and(eq(bewertung.stichtag, stichtag), inArray(bewertung.id, [...gesehen.keys()]), inArray(beteiligung.fondsId, ids))).orderBy(asc(beteiligung.fondsId), asc(bewertung.id));
      });
      return c.json(await jeDatensatz(db, c, ziele, async (tx, protokoll, id) => {
        if (gesehen) {
          const [vorab] = await tx.select({ beteiligungId: bewertung.beteiligungId }).from(bewertung).where(eq(bewertung.id, id));
          if (vorab) {
            await sperreBeteiligung(tx, vorab.beteiligungId);
            const [b] = await tx.select().from(bewertung).where(eq(bewertung.id, id)).for("update");
            if (b?.status === "entwurf" && revision(b, (await ladeVorwerte(tx, [b])).get(id)) !== gesehen.get(id)) {
              throw new Fachfehler(409, "valuation_changed", "The valuation was changed after it was shown.");
            }
          }
        }
        return (await gibBewertungFrei(tx, protokoll, id)).status === "freigegeben" ? "done" : "partial";
      }), 200);
    })
    /** Werte bestätigen: jede eingereichte Kennzahlenabfrage zum Stichtag in Fonds, an denen die Person in Kennzahlen bearbeiten darf. */
    .post("/confirm-values", stichtagKoerper, async (c) => {
      const stichtag = c.req.valid("json").asOf;
      const akteur = aktuellerAkteur(c);
      const ziele = await lese(db, async (tx) => {
        const ids = await fondsFuerAktion(tx, akteur, "bearbeiter", "kennzahlen");
        if (!ids.length) return [];
        return tx.select({ id: kennzahlAbfrage.id, fondsId: beteiligung.fondsId }).from(kennzahlAbfrage).innerJoin(beteiligung, eq(beteiligung.id, kennzahlAbfrage.beteiligungId))
          .where(and(eq(kennzahlAbfrage.periodeEnde, stichtag), eq(kennzahlAbfrage.status, "eingereicht"), inArray(beteiligung.fondsId, ids))).orderBy(asc(beteiligung.fondsId), asc(kennzahlAbfrage.id));
      });
      return c.json(await jeDatensatz(db, c, ziele, async (tx, protokoll, id) => (await bestaetigeAbfrage(tx, protokoll, id), "done")), 200);
    })
    /**
     * Abfragen planen (Issue #648): je aktiver Beteiligung (Einstieg bis zum Quartalsende) ohne Abfrage mit Ende zum Quartalsende (offen, eingereicht oder bestätigt)
     * in Fonds, an denen die Person in Kennzahlen bearbeiten darf, eine Abfrage über die Einzelaktion. Kennzahlen wie die Auswahl der Beteiligung.
     * Empfänger ist die Person des Abfrageplans, sonst die der letzten Abfrage per Mail; ohne Empfänger mit gültiger Adresse wird die Beteiligung
     * übersprungen (`metric_request_recipient_missing`), weil der Link sonst nur einmal in der Antwort stünde. Sprache aus Plan oder letzter Abfrage.
     */
    .post("/plan-requests", abfragenKoerper, async (c) => {
      const e = c.req.valid("json");
      if (e.dueOn < heute()) return fehlerAntwort(c, 400, "metric_request_due_date_past", "The due date is in the past.");
      const akteur = aktuellerAkteur(c);
      const beginn = quartalsbeginn(e.asOf);
      const ziele = await lese(db, async (tx) => {
        const ids = await fondsFuerAktion(tx, akteur, "bearbeiter", "kennzahlen");
        if (!ids.length) return [];
        const vorhanden = tx.select({ id: kennzahlAbfrage.beteiligungId }).from(kennzahlAbfrage)
          // Wie die Zähler der Seite: jede Abfrage mit Ende zum Quartalsende (auch eine monatliche zum letzten Monat) zählt als vorhanden.
          .where(and(eq(kennzahlAbfrage.art, "kennzahlen"), eq(kennzahlAbfrage.periodeEnde, e.asOf), ne(kennzahlAbfrage.status, "widerrufen")));
        return tx.select({ id: beteiligung.id, fondsId: beteiligung.fondsId }).from(beteiligung)
          .where(and(eq(beteiligung.status, "aktiv"), lte(beteiligung.erstinvestment, e.asOf), inArray(beteiligung.fondsId, ids), sql`${beteiligung.id} not in (${vorhanden})`))
          .orderBy(asc(beteiligung.fondsId), asc(beteiligung.id));
      });
      const mail = c.get("mail");
      return c.json(await jeDatensatz(db, c, ziele, async (tx, protokoll, id) => {
        const [plan] = await tx.select({ personId: kennzahlAbfragePlan.personId, sprache: kennzahlAbfragePlan.sprache }).from(kennzahlAbfragePlan).where(eq(kennzahlAbfragePlan.beteiligungId, id));
        const [letzte] = await tx.select({ personId: kennzahlAbfrage.mailPersonId, sprache: kennzahlAbfrage.sprache }).from(kennzahlAbfrage)
          .where(and(eq(kennzahlAbfrage.beteiligungId, id), eq(kennzahlAbfrage.art, "kennzahlen"), isNotNull(kennzahlAbfrage.mailPersonId)))
          .orderBy(desc(kennzahlAbfrage.periodeEnde), desc(kennzahlAbfrage.erstelltAm)).limit(1);
        let empfaenger: string | null = null;
        for (const kandidat of [plan?.personId, letzte?.personId]) {
          if (kandidat && await kennzahlEmpfaenger(tx, id, kandidat)) { empfaenger = kandidat; break; }
        }
        if (!empfaenger) throw new Fachfehler(409, "metric_request_recipient_missing", "There is no contact with a valid email address for this investment.");
        const quelle = plan?.personId === empfaenger ? plan.sprache : letzte?.sprache;
        const sprache = quelle === "de" || quelle === "en" ? quelle : e.language;
        await legeKennzahlAbfrageAn(tx, protokoll, id, { periodeBeginn: beginn, periodeEnde: e.asOf, faelligAm: e.dueOn, sprache, empfaengerPersonId: empfaenger },
          neuesToken(), new Date(Date.now() + 30 * TAGE_MS), mail);
        return "done";
      }), 200);
    })
    /**
     * Meldeläufe starten (Issue #648): je Fonds, an dem die Person im Meldewesen bearbeiten darf, und je aktivierter Definition, deren Rhythmus zu diesem
     * Quartalsende passt, ein Lauf über die Einzelaktion. Gibt es für Fonds, Definition und Zeitraum schon einen Lauf, wird übersprungen
     * (`reporting_run_exists`); eine neue Fassung legt nur die Seite des Laufs an. `id` im Ergebnis ist der Schlüssel der Definition.
     */
    .post("/start-filings", laufKoerper, async (c) => {
      const e = c.req.valid("json");
      const akteur = aktuellerAkteur(c);
      const ziele = await lese(db, async (tx) => {
        const ids = await fondsFuerAktion(tx, akteur, "bearbeiter", "meldewesen");
        if (!ids.length) return [];
        const aktiv = await tx.select({ fondsId: meldeAktivierung.fondsId, schluessel: meldeAktivierung.schluessel, rhythmus: sql<string>`(SELECT d.rhythmus::text FROM melde_definition d WHERE d.schluessel = melde_aktivierung.schluessel ORDER BY d.version DESC LIMIT 1)` })
          .from(meldeAktivierung).where(inArray(meldeAktivierung.fondsId, ids)).orderBy(asc(meldeAktivierung.fondsId), asc(meldeAktivierung.schluessel));
        return aktiv.flatMap((a) => {
          const zeitraum = a.rhythmus ? laufZeitraum(a.rhythmus, e.asOf) : null;
          return zeitraum ? [{ id: a.schluessel, fondsId: a.fondsId, zeitraum }] : [];
        });
      });
      const zeitraeume = new Map(ziele.map((z) => [`${z.fondsId}:${z.id}`, z.zeitraum]));
      const ergebnisse: SammelErgebnis[] = [];
      for (const z of ziele) {
        try {
          await schreibe(db, c, async (tx, protokoll) => {
            const zeitraum = zeitraeume.get(`${z.fondsId}:${z.id}`)!;
            const [vorhanden] = await tx.select({ id: meldeLauf.id }).from(meldeLauf)
              .where(and(eq(meldeLauf.fondsId, z.fondsId), eq(meldeLauf.definitionSchluessel, z.id), eq(meldeLauf.periodeKennung, zeitraum.kennung))).limit(1);
            if (vorhanden) throw new Fachfehler(409, "reporting_run_exists", "There is already a run for this fund, definition and period.");
            await legeLaufAn(tx, protokoll, { fondsId: z.fondsId, definition: z.id, jahr: zeitraum.jahr, nummer: zeitraum.nummer, stichtag: zeitraum.stichtag, sprache: e.language });
          });
          ergebnisse.push({ id: z.id, fundId: z.fondsId, result: "done", code: null });
        } catch (fehler) {
          if (!(fehler instanceof Fachfehler)) throw fehler;
          ergebnisse.push({ id: z.id, fundId: z.fondsId, result: "skipped", code: fehler.code });
        }
      }
      return c.json({ results: ergebnisse, done: ergebnisse.filter((x) => x.result === "done").length, partial: 0, skipped: ergebnisse.filter((x) => x.result === "skipped").length }, 200);
    })
    .get("/", async (c) => {
    const angefragt = c.req.query("asOf");
    if (angefragt !== undefined && !QUARTALSENDE.test(angefragt)) {
      return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "asOf", code: "custom", meldung: "Expected a quarter end (YYYY-03-31, -06-30, -09-30 or -12-31)" }]);
    }
    const stichtag = angefragt ?? letztesQuartalsende(heute());
    return c.json(await lese(db, (tx) => ladeQuartal(tx, c, stichtag)), 200);
  });
}
