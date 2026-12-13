import { aktuellesQuartal, letztesQuartalsende, zeitraum } from "./kennzahlen";

/** Bewertungsrunde des Fonds, soweit der Stichtag des Bogens sie braucht. */
interface Runde {
  stichtag: string;
  status: string;
}

/** Bewertung der Beteiligung, soweit der Stichtag des Bogens sie braucht. */
interface Bewertung {
  stichtag: string;
  status: string;
  ereignisbewertung?: boolean | null;
}

/**
 * Stichtag, mit dem „Bewertung erfassen“ den Bogen öffnet:
 * 1. der Stichtag der laufenden Bewertungsrunde des Fonds (Status Entwurf), zu dem die Beteiligung noch keine Bewertung hat;
 *    Runden vor dem letzten abgeschlossenen Quartalsende gelten als liegengeblieben und zählen nicht;
 * 2. sonst das Ende des letzten abgeschlossenen Quartals, solange dazu weder Entwurf noch Freigabe vorliegt;
 * 3. sonst das Ende des laufenden Quartals (das nächste fällige Quartalsende).
 * Ereignisbewertungen (Verkauf, Wandlung) zählen nicht als Bewertung des Quartals.
 */
export function faelligerBewertungsstichtag(heute: Date, runden: readonly Runde[] | undefined, bewertungen: readonly Bewertung[] | undefined): string {
  const bewertet = new Set((bewertungen ?? [])
    .filter((b) => (b.status === "entwurf" || b.status === "freigegeben") && !b.ereignisbewertung)
    .map((b) => b.stichtag));
  const letztes = letztesQuartalsende(heute);
  const laufend = (runden ?? []).filter((r) => r.status === "entwurf" && r.stichtag >= letztes && !bewertet.has(r.stichtag))
    .sort((a, b) => b.stichtag.localeCompare(a.stichtag))[0];
  if (laufend) return laufend.stichtag;
  if (![...bewertet].some((stichtag) => stichtag >= letztes)) return letztes;
  const q = aktuellesQuartal(heute);
  return zeitraum("quartal", q.jahr, q.nummer).ende;
}
