import { formatDatum, type Sprache } from "@carraway/ui";
import type { Texte } from "../i18n";

export function begruendungAnzeigen(text: string | null, version: number | undefined, t: Texte, sprache: Sprache) {
  if (version && (text === `Valuation policy v${version}` || text === `Bewertungsrichtlinie v${version}`)) {
    return t.bewertungen.richtlinie.standardbegruendung(version);
  }
  const fortgeschrieben = /^Fortgeschrieben vom (\d{4}-\d{2}-\d{2})( \(keine Runde mit Anteilen des Fonds\))?$/.exec(text ?? "");
  return fortgeschrieben
    ? t.runde.fortgeschriebenAm(formatDatum(fortgeschrieben[1]!, sprache), Boolean(fortgeschrieben[2]))
    : text ?? t.gemeinsam.keinWert;
}
