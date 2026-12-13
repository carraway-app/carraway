/**
 * Frist eines Schritts im Quartal (Issue #683) für die Oberfläche: Fälligkeit `stichtag + tage` und verbleibende Tage ab heute. Gleiche Rechnung wie
 * `fristenImQuartal` im Rechenkern, den die Oberfläche nicht lädt.
 */
export type FristSchritt = "daten" | "bewertung" | "freigabe" | "meldung";

const tagesnummer = (datum: string) => {
  const [j, m, t] = datum.split("-").map(Number) as [number, number, number];
  return Date.UTC(j, m - 1, t) / 86_400_000;
};

export function fristFuer(stichtag: string, fristen: Partial<Record<`${FristSchritt}Tage`, number>> | null | undefined, schritt: FristSchritt, heute: string) {
  const tage = fristen?.[`${schritt}Tage`];
  if (!tage) return null;
  const faellig = tagesnummer(stichtag) + tage;
  return { faelligAm: new Date(faellig * 86_400_000).toISOString().slice(0, 10), tage: faellig - tagesnummer(heute) };
}
