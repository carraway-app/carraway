import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { validator } from "hono/validator";
import { bericht, beteiligung, bewertung, fonds, kennzahlAbfrage, meldeLauf, type Db, type FondsRolle } from "@carraway/db";
import { aktuellerAkteur, hatRolle, sichtbareFonds, type Akteur } from "../anmeldung/akteur";
import { Fachfehler } from "../fehler";
import { gibBewertungFrei } from "../instrumente/bewertung";
import { bestaetigeAbfrage } from "./kennzahlen";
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

export interface QuartalFonds {
  fundId: string;
  fundName: string;
  shortName: string | null;
  /** Nur Stufen, deren Bereich die Person an diesem Fonds hat. */
  stages: Partial<Record<QuartalStufe, QuartalZaehler>>;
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
  const fondsZeilen = await tx.select({ id: fonds.id, name: fonds.name, kurzname: fonds.kurzname }).from(fonds)
    .where(ids ? inArray(fonds.id, ids) : undefined).orderBy(asc(fonds.name), asc(fonds.id));
  const daten = new Map<QuartalFonds["fundId"], QuartalFonds>(fondsZeilen.map((f) => [f.id, { fundId: f.id, fundName: f.name, shortName: f.kurzname, stages: {} }]));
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
    for (const z of await zaehle(tx, stufe, fuer, stichtag)) {
      const ziel = daten.get(z.fondsId)?.stages[stufe];
      const status = STATUS_API[z.status];
      if (!ziel || !status || !(status in ziel)) continue;
      ziel[status] = (ziel[status] ?? 0) + z.anzahl;
      total[stufe]![status] = (total[stufe]![status] ?? 0) + z.anzahl;
    }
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

/** Körper der Sammelaktionen: `{ asOf }` mit einem Quartalsende (öffentlicher Name, keine Übersetzung nötig). */
const stichtagKoerper = validator("json", (wert, c) => {
  const asOf = (wert as { asOf?: unknown } | null)?.asOf;
  if (typeof asOf === "string" && QUARTALSENDE.test(asOf)) return { asOf };
  return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "asOf", code: "custom", meldung: "Expected a quarter end" }]);
});

export function quartalRouten(db: Db) {
  return new Hono()
    /**
     * Sammelfreigabe der Bewertungen zum Stichtag: jeder offene Entwurf in Fonds, an denen die Person in Portfolio freigeben darf, über die Freigabe der
     * Einzelbewertung. Eigene oder selbst bearbeitete Entwürfe und eine zweite Freigabe derselben Person werden übersprungen (Vier-Augen).
     */
    .post("/approve-valuations", stichtagKoerper, async (c) => {
      const stichtag = c.req.valid("json").asOf;
      const akteur = aktuellerAkteur(c);
      const ziele = await lese(db, async (tx) => {
        const ids = akteur.technisch ? [] : await fondsFuerAktion(tx, akteur, "freigeber", "portfolio");
        if (!ids.length) return [];
        return tx.select({ id: bewertung.id, fondsId: beteiligung.fondsId }).from(bewertung).innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
          .where(and(eq(bewertung.stichtag, stichtag), eq(bewertung.status, "entwurf"), inArray(beteiligung.fondsId, ids))).orderBy(asc(beteiligung.fondsId), asc(bewertung.id));
      });
      return c.json(await jeDatensatz(db, c, ziele, async (tx, protokoll, id) => ((await gibBewertungFrei(tx, protokoll, id)).status === "freigegeben" ? "done" : "partial")), 200);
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
    .get("/", async (c) => {
    const angefragt = c.req.query("asOf");
    if (angefragt !== undefined && !QUARTALSENDE.test(angefragt)) {
      return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "asOf", code: "custom", meldung: "Expected a quarter end (YYYY-03-31, -06-30, -09-30 or -12-31)" }]);
    }
    const stichtag = angefragt ?? letztesQuartalsende(heute());
    return c.json(await lese(db, (tx) => ladeQuartal(tx, c, stichtag)), 200);
  });
}
