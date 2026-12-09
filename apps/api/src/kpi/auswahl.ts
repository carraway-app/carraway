import { aenderung, beteiligung, beteiligungKennzahlAuswahl, fondsKennzahl } from "@carraway/db";
import { and, asc, eq, gt, or } from "drizzle-orm";
import type { Tx } from "../zeitlimit";

export async function ladeKennzahlAuswahl(tx: Pick<Tx, "select">, fondsId: string, beteiligungId?: string, wissensstand?: string) {
  let standard = (await tx.select({ schluessel: fondsKennzahl.schluessel }).from(fondsKennzahl)
    .where(eq(fondsKennzahl.fondsId, fondsId)).orderBy(asc(fondsKennzahl.reihenfolge), asc(fondsKennzahl.schluessel))).map((z) => z.schluessel);
  const zeilen = await tx.select().from(beteiligungKennzahlAuswahl)
    .innerJoin(beteiligung, eq(beteiligung.id, beteiligungKennzahlAuswahl.beteiligungId))
    .where(beteiligungId ? eq(beteiligung.id, beteiligungId) : eq(beteiligung.fondsId, fondsId))
    .orderBy(asc(beteiligungKennzahlAuswahl.schluessel));
  const abweichungen = new Map<string, Map<string, boolean>>();
  for (const { beteiligung_kennzahl_auswahl: z } of zeilen) {
    const meine = abweichungen.get(z.beteiligungId) ?? new Map<string, boolean>();
    meine.set(z.schluessel, z.angefordert);
    abweichungen.set(z.beteiligungId, meine);
  }
  if (beteiligungId && wissensstand) {
    // Der erste spätere Schreibvorgang hält noch den Satz vor dieser Änderung fest.
    const spaeter = await tx.select({ tabelle: aenderung.tabelle, vorher: aenderung.vorher }).from(aenderung)
      .where(and(gt(aenderung.am, new Date(wissensstand)), or(
        and(eq(aenderung.tabelle, "fonds_kennzahl"), eq(aenderung.datensatzId, fondsId)),
        and(eq(aenderung.tabelle, "beteiligung_kennzahl_auswahl"), eq(aenderung.datensatzId, beteiligungId)),
      ))).orderBy(asc(aenderung.am), asc(aenderung.id));
    const alterStandard = spaeter.find((z) => z.tabelle === "fonds_kennzahl")?.vorher as { schluessel?: string[] } | undefined;
    if (alterStandard?.schluessel) standard = alterStandard.schluessel;
    const alteAbweichungen = spaeter.find((z) => z.tabelle === "beteiligung_kennzahl_auswahl")?.vorher;
    if (Array.isArray(alteAbweichungen)) abweichungen.set(beteiligungId, new Map(alteAbweichungen));
  }
  return {
    standard,
    abweichungen,
    fuer(id: string) {
      const meine = abweichungen.get(id);
      if (!meine) return standard;
      return [...new Set([...standard, ...[...meine].filter(([, angefordert]) => angefordert).map(([s]) => s)])]
        .filter((s) => meine.get(s) !== false);
    },
  };
}
