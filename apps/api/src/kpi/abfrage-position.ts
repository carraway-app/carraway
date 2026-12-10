import { asc, eq } from "drizzle-orm";
import { kennzahlAbfragePosition, kennzahlDefinition, type KennzahlAbfrage } from "@carraway/db";
import { kpiZeitraumAus } from "@carraway/rechenkern";
import type { Tx } from "../zeitlimit";

export const MITTELABFLUSS = "mittelabfluss_monat";
export const KONTOSTAND = "liquiditaet";

export function monatImQuartal(beginn: string, monat: number) {
  const start = new Date(`${beginn}T00:00:00Z`);
  const schluessel = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + monat - 1, 1)).toISOString().slice(0, 7);
  return kpiZeitraumAus(schluessel)!;
}

export async function ladeAbfragePositionen(tx: Tx, a: Pick<KennzahlAbfrage, "id" | "periodeBeginn" | "periodeEnde">) {
  const positionen = await tx.select({ d: kennzahlDefinition, monat: kennzahlAbfragePosition.monatImQuartal })
    .from(kennzahlAbfragePosition)
    .innerJoin(kennzahlDefinition, eq(kennzahlDefinition.id, kennzahlAbfragePosition.definitionId))
    .where(eq(kennzahlAbfragePosition.abfrageId, a.id))
    .orderBy(asc(kennzahlDefinition.reihenfolge), asc(kennzahlDefinition.schluessel), asc(kennzahlAbfragePosition.monatImQuartal));
  return positionen.map(({ d, monat }) => {
    const periode = monat ? monatImQuartal(a.periodeBeginn, monat) : null;
    return {
      d,
      monat,
      schluessel: monat ? `${d.schluessel}:${monat}` : d.schluessel,
      periodeBeginn: periode?.beginn ?? a.periodeBeginn,
      periodeEnde: periode?.ende ?? a.periodeEnde,
    };
  });
}
