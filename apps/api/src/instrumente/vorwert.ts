import { and, desc, eq, inArray } from "drizzle-orm";
import { bewertung } from "@carraway/db";
import type { Tx } from "../zeitlimit";

export interface Vorwert {
  wert: string;
  methode: (typeof bewertung.$inferSelect)["methode"];
  stichtag: string;
}

/**
 * Bisheriger Wert eines Entwurfs, gegen den die Freigabe entscheidet: die geltende Bewertung desselben Stichtags (die der Entwurf ersetzt),
 * sonst die letzte freigegebene davor. Eine Abfrage für alle Entwürfe; Schlüssel ist die ID des Entwurfs.
 */
export async function ladeVorwerte(tx: Tx, entwuerfe: readonly { id: string; beteiligungId: string; stichtag: string; status: string }[]) {
  const offen = entwuerfe.filter((e) => e.status === "entwurf");
  const ergebnis = new Map<string, Vorwert>();
  if (!offen.length) return ergebnis;
  const geltend = await tx
    .select({ beteiligungId: bewertung.beteiligungId, wert: bewertung.wert, methode: bewertung.methode, stichtag: bewertung.stichtag })
    .from(bewertung)
    .where(and(eq(bewertung.status, "freigegeben"), inArray(bewertung.beteiligungId, [...new Set(offen.map((e) => e.beteiligungId))])))
    .orderBy(desc(bewertung.stichtag));
  for (const e of offen) {
    const v = geltend.find((g) => g.beteiligungId === e.beteiligungId && g.stichtag <= e.stichtag);
    if (v) ergebnis.set(e.id, { wert: v.wert, methode: v.methode, stichtag: v.stichtag });
  }
  return ergebnis;
}
