import { Decimal } from "@carraway/rechenkern";
import { sql } from "drizzle-orm";
import { verlaufsStichtage } from "../portfolio/uebersicht";
import type { Tx } from "../zeitlimit";
import { geldlos } from "../instrumente/geldfluss";
import { ladeStatusGrundlagen, statusZum } from "./beteiligungsstatus";
import { wertansatz, wirksameBewertung } from "./fonds";
import { ladeSnapshots } from "./snapshot";
import { bisStand, ohneStornoPaare } from "./zeitstand";

/** Ab dieser Änderung gegenüber der vorigen Bewertung einer Beteiligung steht ein Ereignis in der Zeitlinie (Anteil vom Betrag zuvor). */
export const SCHWELLE_WERTAENDERUNG = new Decimal("0.2");
/** Obergrenze der Quartale (40 Jahre); ältere fallen weg. */
const MAX_QUARTALE = 160;

/** Die Werte gehen unverändert nach außen (Feld `category` wird nicht übersetzt). */
export type ZeitlinieKategorie = "entry" | "exit" | "write_off" | "round" | "value_change" | "capital_call" | "distribution";

export interface ZeitlinieEreignis {
  id: string;
  datum: string;
  kategorie: ZeitlinieKategorie;
  name: string | null;
  /** Bezeichnung der Finanzierungsrunde, sonst `null`. */
  rundenname: string | null;
  betrag: string | null;
  vorherigerBetrag: string | null;
  organisationId: string | null;
  beteiligungId: string | null;
}

export interface ZeitliniePunkt {
  stichtag: string;
  portfoliowert: string;
  /** Nur, wo ein gespeicherter, aktueller Stand vorliegt. */
  nav: string | null;
}

type Beteiligung = { id: string; organisation_id: string; name: string; erstinvestment: string; status: string };

/**
 * Wert des Portfolios je Quartalsende seit Auflage und zum Stichtag nach denselben Regeln wie der Portfoliowert der Übersicht: je gehaltener
 * Beteiligung die letzte wirksame Bewertung, Wertansatz und Status aus denselben Funktionen. Alle Eingangsdaten werden einmal gelesen; die
 * Zahl der Abfragen hängt nicht von der Zahl der Quartale ab.
 */
export async function ladeZeitlinie(tx: Pick<Tx, "execute">, fondsId: string, stichtag: string, stand: string | undefined, mitKapital: boolean) {
  const { rows: beteiligungen } = await tx.execute<Beteiligung>(sql`
    SELECT b.id, o.id AS organisation_id, o.name, b.erstinvestment::text AS erstinvestment, b.status::text AS status
    FROM beteiligung b JOIN organisation o ON o.id = b.organisation_id
    WHERE b.fonds_id = ${fondsId} AND b.erstinvestment <= ${stichtag}::date
    ORDER BY o.name, b.id`);
  const { rows: bewertungen } = await tx.execute<{ id: string; beteiligung_id: string; stichtag: string; wert: string }>(sql`
    SELECT w.id, w.beteiligung_id, w.stichtag::text AS stichtag, w.wert::text AS wert
    FROM bewertung w JOIN beteiligung b ON b.id = w.beteiligung_id
    WHERE b.fonds_id = ${fondsId} AND w.stichtag <= ${stichtag}::date AND ${wirksameBewertung("w", stand)}
    ORDER BY w.stichtag`);
  const { rows: buchungen } = await tx.execute<{ beteiligung_id: string; art: string; betrag: string; valuta: string; geldlos: boolean }>(sql`
    SELECT v.beteiligung_id, v.art::text AS art, v.betrag::text AS betrag, v.valuta::text AS valuta, ${geldlos("v")} AS geldlos
    FROM vorgang v JOIN beteiligung b ON b.id = v.beteiligung_id
    WHERE b.fonds_id = ${fondsId} AND v.valuta <= ${stichtag}::date AND v.art IN ('auszahlung', 'rueckfluss')${bisStand(sql.raw("v.erfasst_am"), stand)}`);
  const { rows: runden } = await tx.execute<{ id: string; organisation_id: string; bezeichnung: string; datum: string }>(sql`
    SELECT r.id, r.organisation_id, r.bezeichnung, r.datum::text AS datum FROM finanzierungsrunde r
    WHERE r.status = 'abgeschlossen' AND r.datum <= ${stichtag}::date${bisStand(sql.raw("r.erstellt_am"), stand)}
      AND r.organisation_id IN (SELECT organisation_id FROM beteiligung WHERE fonds_id = ${fondsId})`);
  const statusGrundlagen = await ladeStatusGrundlagen(tx, { fondsId }, stand);

  const bewertungenJe = gruppiere(bewertungen, (w) => w.beteiligung_id);
  const buchungenJe = gruppiere(buchungen, (v) => v.beteiligung_id);

  const tage = beteiligungen.length === 0 ? [] : quartalsTage(beteiligungen.map((b) => b.erstinvestment).sort()[0]!, stichtag);
  const gespeichert = stand === undefined ? await ladeSnapshots(tx, fondsId, tage) : new Map();
  const punkte: ZeitliniePunkt[] = tage.map((tag) => {
    const status = statusZum(statusGrundlagen, tag);
    let summe = new Decimal(0);
    for (const b of beteiligungen) {
      if (b.erstinvestment > tag) continue;
      const bewertung = bewertungenJe.get(b.id)?.findLast((w) => w.stichtag <= tag);
      if (!bewertung) continue;
      const wirksam = status.get(b.id);
      const rueckfluss = buchungenJe.get(b.id)?.some((v) => v.art === "rueckfluss" && Number(v.betrag) > 0 && v.valuta <= tag) ?? false;
      const { ausgeschieden, bewertet } = wertansatz(wirksam?.status ?? b.status, rueckfluss, wirksam, bewertung.wert);
      if (!ausgeschieden) summe = summe.plus(bewertet);
    }
    const snapshot = gespeichert.get(tag);
    return { stichtag: tag, portfoliowert: summe.toFixed(2), nav: snapshot && !snapshot.snapshot?.veraltet ? (snapshot.uebersicht.kennzahlen.nav.wert as string | null) : null };
  });

  const ereignisse: ZeitlinieEreignis[] = [];
  const zum = statusZum(statusGrundlagen, stichtag);
  const summeAm = (id: string, art: string, datum: string) => {
    const posten = (buchungenJe.get(id) ?? []).filter((v) => v.art === art && v.valuta === datum && !v.geldlos);
    return posten.length === 0 ? null : posten.reduce((s, v) => s.plus(v.betrag), new Decimal(0)).toFixed(2);
  };
  const ereignis = (b: Beteiligung, kategorie: ZeitlinieKategorie, id: string, datum: string, betrag: string | null, vorherigerBetrag: string | null = null) =>
    ereignisse.push({ id, datum, kategorie, name: b.name, rundenname: null, betrag, vorherigerBetrag, organisationId: b.organisation_id, beteiligungId: b.id });
  for (const b of beteiligungen) {
    ereignis(b, "entry", `einstieg:${b.id}`, b.erstinvestment, summeAm(b.id, "auszahlung", b.erstinvestment));
    const w = zum.get(b.id);
    if (w?.austritt?.datum && w.austritt.datum <= stichtag && w.status !== "aktiv") {
      ereignis(b, w.status === "exit" ? "exit" : "write_off", `ausstieg:${b.id}`, w.austritt.datum, summeAm(b.id, "rueckfluss", w.austritt.datum));
    }
    const reihe = bewertungenJe.get(b.id) ?? [];
    for (let i = 1; i < reihe.length; i++) {
      const vorher = new Decimal(reihe[i - 1]!.wert);
      const neu = new Decimal(reihe[i]!.wert);
      // Ab dem Ausstieg erzählt dessen Ereignis die Änderung.
      if (w?.austritt?.datum && reihe[i]!.stichtag >= w.austritt.datum) continue;
      if (vorher.isZero() || neu.minus(vorher).abs().div(vorher.abs()).lt(SCHWELLE_WERTAENDERUNG)) continue;
      ereignis(b, "value_change", `wert:${reihe[i]!.id}`, reihe[i]!.stichtag, neu.toFixed(2), vorher.toFixed(2));
    }
  }
  for (const r of runden) {
    // Nur Runden in der Haltedauer: ab dem Einstieg bis zum Austritt. Nach dem Ausstieg ist die Runde kein Ereignis des Fonds mehr.
    const b = beteiligungen.find((x) => {
      const w = zum.get(x.id);
      const austritt = w && w.status !== "aktiv" ? w.austritt?.datum : undefined;
      return x.organisation_id === r.organisation_id && x.erstinvestment <= r.datum && (!austritt || r.datum <= austritt);
    });
    if (b) {
      ereignis(b, "round", `runde:${r.id}`, r.datum, null);
      ereignisse.at(-1)!.rundenname = r.bezeichnung;
    }
  }
  if (mitKapital) {
    const { rows } = await tx.execute<{ id: string; art: string; betrag: string; valuta: string }>(sql`
      SELECT f.id, f.art::text AS art, f.betrag::text AS betrag, f.valuta::text AS valuta FROM fonds_bewegung f
      WHERE f.fonds_id = ${fondsId} AND f.art IN ('abruf', 'ausschuettung') AND f.valuta <= ${stichtag}::date${bisStand(sql.raw("f.erfasst_am"), stand)}
        AND ${ohneStornoPaare("f", stichtag, stand)}`);
    for (const f of rows) {
      ereignisse.push({ id: `bewegung:${f.id}`, datum: f.valuta, kategorie: f.art === "abruf" ? "capital_call" : "distribution", name: null, rundenname: null, betrag: new Decimal(f.betrag).toFixed(2), vorherigerBetrag: null, organisationId: null, beteiligungId: null });
    }
  }
  ereignisse.sort((a, b) => a.datum.localeCompare(b.datum) || a.kategorie.localeCompare(b.kategorie) || a.id.localeCompare(b.id));
  return { punkte, ereignisse };
}

function gruppiere<T>(zeilen: readonly T[], schluessel: (z: T) => string): Map<string, T[]> {
  const gruppen = new Map<string, T[]>();
  for (const z of zeilen) (gruppen.get(schluessel(z)) ?? gruppen.set(schluessel(z), []).get(schluessel(z))!).push(z);
  return gruppen;
}

/** Alle Quartalsenden ab dem Quartal des ersten Einstiegs bis zum Stichtag, dazu der Stichtag selbst. */
function quartalsTage(ab: string, stichtag: string): string[] {
  const quartal = (tag: string) => Number(tag.slice(0, 4)) * 4 + Math.floor((Number(tag.slice(5, 7)) - 1) / 3);
  const anzahl = Math.min(MAX_QUARTALE, Math.max(0, quartal(stichtag) - quartal(ab) + 1));
  return verlaufsStichtage(stichtag, anzahl).filter((tag) => tag >= ab || tag === stichtag);
}
