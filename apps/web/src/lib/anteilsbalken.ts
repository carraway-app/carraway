/** Rundenposition, wie sie die Beteiligung liefert (Anteile als Dezimaltext). */
export type BalkenPosition = { investor: { art: string; id: string | null; name: string }; anteile: string | null; diesesFonds: boolean };
export type BalkenRunde = { id: string; bezeichnung: string; datum: string; anteileGesamtNach: string | null; positionen: BalkenPosition[] };

/** Anteile nach einer Runde als Bruchteile von 1: dieser Fonds, neue Investoren der Runde, frühere Investoren, übrige Anteile. */
export type Anteilsbalken = {
  id: string;
  bezeichnung: string;
  datum: string;
  fonds: number;
  neu: number;
  frueher: number;
  uebrig: number;
};

const zahl = (wert: string | null) => {
  const n = Number(wert ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Anteile je Runde aus den gezeichneten Positionen, kumuliert über die Runden in zeitlicher Folge. „Übrig“ ist der Rest bis zur Zahl der
 * Anteile nach der Runde (Gründer, Pool, Anteile ohne erfasste Position). Übertragungen und Ausübungen zwischen den Runden bleiben außen vor;
 * die genaue Verteilung zum Stichtag zeigt die Kapitaltabelle. Runden ohne Zahl der Anteile entfallen.
 */
export function anteilsbalken(runden: readonly BalkenRunde[]): Anteilsbalken[] {
  const sortiert = [...runden].sort((a, b) => a.datum.localeCompare(b.datum));
  let fonds = 0;
  let andere = 0;
  const ergebnis: Anteilsbalken[] = [];
  for (const r of sortiert) {
    const fondsNeu = r.positionen.filter((p) => p.diesesFonds).reduce((s, p) => s + zahl(p.anteile), 0);
    const andereNeu = r.positionen.filter((p) => !p.diesesFonds).reduce((s, p) => s + zahl(p.anteile), 0);
    const frueher = andere;
    fonds += fondsNeu;
    andere += andereNeu;
    const gesamt = Math.max(zahl(r.anteileGesamtNach), fonds + andere);
    if (gesamt === 0) continue;
    ergebnis.push({
      id: r.id,
      bezeichnung: r.bezeichnung,
      datum: r.datum,
      fonds: fonds / gesamt,
      neu: andereNeu / gesamt,
      frueher: frueher / gesamt,
      uebrig: Math.max(0, gesamt - fonds - andere) / gesamt,
    });
  }
  return ergebnis;
}
