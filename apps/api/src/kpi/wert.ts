import { asc, inArray, sql } from "drizzle-orm";
import { kennzahlDefinition, kennzahlWert, type KennzahlDefinition } from "@carraway/db";
import { Decimal, kpiPeriodenart, kpiZeitraumPasst, type KpiPeriodenart, type KpiTyp } from "@carraway/rechenkern";
import { Fachfehler } from "../fehler";
import type { Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";

/**
 * Gemeinsame Regeln für Kennzahlenwerte: Eingabe je Typ, Auflösung der Katalogversion, Prüfung des Zeitraums. Interne und externe
 * Eingabe laufen über dieselben Funktionen.
 */

const DEZIMAL = /^-?\d{1,16}(\.\d{1,2})?$/;
const DEZIMAL_ZAHL = /^-?\d{1,16}(\.\d{1,4})?$/;
const MAX_TEXT = 2000;

/** Kanonischer Text eines Wertes (Zahl mit Punkt ohne überflüssige Nullen, `ja`/`nein`, Freitext); wirft 400 `metric_value_invalid`. */
export function kanonischerWert(typ: KpiTyp, roh: string): string {
  const ungueltig = (grund: string) => new Fachfehler(400, "metric_value_invalid", `The value is invalid for this metric (${grund}).`, { grund });
  if (typ === "ja_nein") {
    if (roh !== "ja" && roh !== "nein") throw ungueltig("ja or nein");
    return roh;
  }
  if (typ === "text") {
    const text = roh.trim();
    if (text === "" || text.length > MAX_TEXT) throw ungueltig(`text with 1 to ${MAX_TEXT} characters`);
    return text;
  }
  const erlaubt = typ === "betrag" ? DEZIMAL : DEZIMAL_ZAHL;
  if (!erlaubt.test(roh)) throw ungueltig(typ === "betrag" ? "decimal number with a point and at most two decimal places" : "decimal number with a point and at most four decimal places");
  const zahl = new Decimal(roh);
  if (typ === "prozent" && zahl.abs().greaterThan(1_000_000)) throw ungueltig("percentage too large");
  return zahl.isZero() ? "0" : zahl.toFixed();
}

export async function ladeKatalogVersionen(tx: Tx, schluessel?: string[]) {
  const definitionen = new Map<string, KennzahlDefinition[]>();
  if (schluessel?.length === 0) return definitionen;
  const zeilen = await tx.select().from(kennzahlDefinition).where(schluessel ? inArray(kennzahlDefinition.schluessel, schluessel) : undefined)
    .orderBy(asc(kennzahlDefinition.katalogVersion));
  for (const z of zeilen) {
    const versionen = definitionen.get(z.schluessel) ?? [];
    versionen.push(z);
    definitionen.set(z.schluessel, versionen);
  }
  return definitionen;
}

/** Gültige Definition zum Stichtag; vor dem ersten Gültigkeitstag gilt die erste Version rückwärts. */
export function katalogVersionAm(versionen: KennzahlDefinition[] | undefined, datum: string) {
  const erste = versionen?.[0];
  return erste && erste.gueltigAb > datum ? erste
    : versionen?.findLast((d) => d.gueltigAb <= datum && (d.gueltigBis === null || d.gueltigBis >= datum));
}

export async function geltendeDefinition(tx: Tx, schluessel: string, datum: string): Promise<KennzahlDefinition> {
  const definition = katalogVersionAm((await ladeKatalogVersionen(tx, [schluessel])).get(schluessel), datum);
  if (definition) return definition;
  throw new Fachfehler(404, "metric_not_found", `The metric "${schluessel}" does not exist in the catalog for this period.`, { schluessel });
}

/** Zeitraum eines Wertes oder einer Anfrage: ein ganzer Kalendermonat, ein Quartal oder ein Jahr; nicht feiner als die Erhebung der Kennzahl. */
export function pruefeZeitraum(beginn: string, ende: string, definition?: Pick<KennzahlDefinition, "periodizitaet" | "schluessel">): KpiPeriodenart {
  const art = kpiPeriodenart(beginn, ende);
  if (!art) throw new Fachfehler(400, "metric_period_invalid", "The period must be a whole calendar month, a calendar quarter or a calendar year.");
  if (definition && !kpiZeitraumPasst(art, definition.periodizitaet)) {
    throw new Fachfehler(400, "metric_period_too_fine", `The metric "${definition.schluessel}" is collected at most ${definition.periodizitaet === "jahr" ? "annually" : "quarterly"}; the period is finer.`, { schluessel: definition.schluessel });
  }
  return art;
}

/** Zeile für Antworten und das Protokoll ohne das Geheimnis der Anfrage (`token_hash`). */
export function ohneToken<T extends { tokenHash?: unknown }>(zeile: T): Omit<T, "tokenHash"> {
  const { tokenHash: _weg, ...rest } = zeile;
  return rest;
}

export interface NeuerKennzahlWert {
  schluessel: string;
  periodeBeginn: string;
  periodeEnde: string;
  szenario: (typeof kennzahlWert.$inferInsert)["szenario"];
  wert: string;
  kommentar?: string | null | undefined;
  geschaetzt?: boolean | undefined;
  quellenangabe?: string | null | undefined;
}

/**
 * Legt einen Kennzahlenwert einer Beteiligung als ENTWURF aus eigener Eingabe an (Katalogversion zum Zeitraum, Prüfung von Zeitraum und Wert, ein offener Eintrag
 * je Kennzahl, Zeitraum und Szenario). Gemeinsamer Weg der Eingabe von Hand und der Übernahme aus der KI-Auslesung; bestätigt wird in der Kennzahlenerfassung.
 * Die Beteiligung muss der Aufrufer geprüft haben.
 */
export async function legeKennzahlEntwurfAn(tx: Tx, protokoll: Protokollant, beteiligungId: string, e: NeuerKennzahlWert, quelle: "intern" | "import" = "intern") {
  // Parallele manuelle Eingaben und Bestätigungen prüfen offene Werte nacheinander.
  await tx.execute(sql`SELECT id FROM beteiligung WHERE id = ${beteiligungId} FOR UPDATE`);
  const d = await geltendeDefinition(tx, e.schluessel, e.periodeEnde);
  pruefeZeitraum(e.periodeBeginn, e.periodeEnde, d);
  const wert = kanonischerWert(d.typ, e.wert);
  // Offene Einträge gleicher Kennzahl, Zeitraum und Szenario aus eigener Eingabe: bitte den vorhandenen ändern.
  const { rows: offen } = await tx.execute<{ id: string }>(sql`
    SELECT w.id FROM kennzahl_wert w JOIN kennzahl_definition k ON k.id = w.definition_id
    WHERE w.beteiligung_id = ${beteiligungId} AND k.schluessel = ${e.schluessel} AND w.periode_beginn = ${e.periodeBeginn}::date AND w.periode_ende = ${e.periodeEnde}::date
      AND w.szenario = ${e.szenario} AND w.quelle IN ('intern', 'import') AND w.status <> 'bestaetigt' AND w.verworfen_am IS NULL`);
  if (offen[0]) throw new Fachfehler(409, "metric_value_pending_exists", "There is already a pending value for this period; please change the existing one.", { wertId: offen[0].id });
  const [zeile] = await speichereGepruefteKennzahlEntwuerfe(tx, protokoll, [{
    beteiligungId, definitionId: d.id, periodeBeginn: e.periodeBeginn, periodeEnde: e.periodeEnde, szenario: e.szenario, wert,
    quelle, erfasstVon: protokoll.akteur, kommentar: e.kommentar ?? null, geschaetzt: e.geschaetzt ?? false, quellenangabe: e.quellenangabe ?? null,
  }]);
  return { zeile: zeile!, definition: d };
}

/** Schreibt bereits geprüfte Eingaben im selben Vorgang wie ihre Protokolleinträge. */
export async function speichereGepruefteKennzahlEntwuerfe(tx: Tx, protokoll: Protokollant, daten: (typeof kennzahlWert.$inferInsert)[]) {
  const zeilen = await tx.insert(kennzahlWert).values(daten.map((z) => ({ ...z, status: "entwurf" as const }))).returning();
  await protokoll.mehrere(zeilen.map((z) => ({ aktion: "anlegen", tabelle: "kennzahl_wert", datensatzId: z.id, nachher: z })));
  return zeilen;
}

/** Bestätigt gesperrte Werte mit demselben Bestätigungszeitpunkt. */
export async function bestaetigeKennzahlWerte(tx: Tx, protokoll: Protokollant, werte: (typeof kennzahlWert.$inferSelect)[], jetzt = new Date()) {
  if (werte.length === 0) return [];
  for (const w of werte) {
    if (w.status === "bestaetigt") throw new Fachfehler(409, "metric_value_confirmed", "The value has already been confirmed.");
    if (w.verworfenAm !== null) throw new Fachfehler(409, "metric_value_rejected", "The value has been rejected.");
    if (w.quelle === "unternehmen" && w.status !== "eingereicht") throw new Fachfehler(409, "metric_value_not_submitted", "A value from the metric request can only be confirmed once the company has submitted it.");
  }
  const vorher = new Map(werte.map((w) => [w.id, w]));
  const zeilen = await tx.update(kennzahlWert).set({ status: "bestaetigt", bestaetigtVon: protokoll.akteur, bestaetigtAm: jetzt })
    .where(inArray(kennzahlWert.id, werte.map((w) => w.id))).returning();
  await protokoll.mehrere(zeilen.map((w) => ({ aktion: "bestaetigen", tabelle: "kennzahl_wert", datensatzId: w.id, vorher: vorher.get(w.id), nachher: w })));
  return zeilen;
}
