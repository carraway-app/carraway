import { aktivitaet, aktivitaetSync, benutzer, deal, dealPhasenwechsel } from "@carraway/db";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { hatRolle, type Akteur } from "../anmeldung/akteur";
import { hatBereich } from "../rechte/bereiche";
import { fristAktivitaetSichtbar } from "../rechte/fristen-sicht";
import { sourceActive } from "../rechte/sichtbarkeit";
import { heute } from "../schreiben";
import type { Tx } from "../zeitlimit";

/** Ergänzt nur die sichtbaren Karten der angefragten Board-Spalten, in zwei gebündelten Abfragen. */
export async function ladeDealKartenstand(tx: Tx, ids: string[], akteur: Akteur, sichtbar: SQL | undefined) {
  if (!ids.length) return [];
  const heuteIso = heute();
  const jetzt = new Date();
  const im = alias(benutzer, "karten_investmentmanager");
  const pl = alias(benutzer, "karten_projektleiter");
  const karten = await tx.select({
    id: deal.id,
    fondsId: deal.fondsId,
    investmentmanagerName: im.name,
    projektleiterName: pl.name,
    phaseSeit: sql<string>`coalesce(
      (select max(${dealPhasenwechsel.am}) from ${dealPhasenwechsel}
        where ${dealPhasenwechsel.dealId} = ${deal.id} and ${dealPhasenwechsel.nachPhase} = ${deal.phase}),
      ${deal.eingangsdatum}
    )::text`,
  }).from(deal)
    .leftJoin(im, eq(im.id, deal.investmentmanagerId))
    .leftJoin(pl, eq(pl.id, deal.projektleiterId))
    .where(and(inArray(deal.id, ids), sichtbar));

  const mitAktivitaet = new Set(hatBereich(akteur, "kontakte")
    ? karten.filter((k) => !k.fondsId || hatRolle(akteur, k.fondsId, "betrachter", "kontakte")).map((k) => k.id)
    : []);
  const geplant = sql`coalesce(${aktivitaetSync.beginn} >= ${jetzt.toISOString()}::timestamptz,
    ${aktivitaet.datum} > ${heuteIso}::date or (${aktivitaet.art} = 'termin' and ${aktivitaet.datum} = ${heuteIso}::date))`;
  const offen = sql`${aktivitaet.wiedervorlageErledigtAm} is null`;
  const tage = mitAktivitaet.size ? await tx.select({
    dealId: aktivitaet.dealId,
    naechsteAktivitaet: sql<string | null>`least(
      min(${aktivitaet.datum}) filter (where ${geplant}),
      min(${aktivitaet.wiedervorlage}) filter (where ${offen} and ${aktivitaet.wiedervorlage} >= ${heuteIso}::date)
    )::text`,
    letzteAktivitaet: sql<string | null>`(max(${aktivitaet.datum}) filter (where not ${geplant}))::text`,
    ueberfaelligeWiedervorlage: sql<string | null>`(min(${aktivitaet.wiedervorlage}) filter
      (where ${offen} and ${aktivitaet.wiedervorlage} < ${heuteIso}::date))::text`,
  }).from(aktivitaet)
    .leftJoin(aktivitaetSync, eq(aktivitaetSync.aktivitaetId, aktivitaet.id))
    .where(and(inArray(aktivitaet.dealId, [...mitAktivitaet]), sourceActive("note", aktivitaet.id), fristAktivitaetSichtbar(akteur.id, aktivitaet.id)))
    .groupBy(aktivitaet.dealId) : [];
  const jeDeal = new Map(tage.map((d) => [d.dealId, d]));

  return karten.map((karte) => {
    const daten = jeDeal.get(karte.id);
    return {
      ...karte,
      aktivitaetSichtbar: mitAktivitaet.has(karte.id),
      naechsteAktivitaet: daten?.naechsteAktivitaet ?? null,
      letzteAktivitaet: daten?.letzteAktivitaet ?? null,
      ueberfaelligeWiedervorlage: daten?.ueberfaelligeWiedervorlage ?? null,
    };
  });
}
