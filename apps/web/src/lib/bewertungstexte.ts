import { formatDatum, type Sprache } from "@carraway/ui";
import type { Texte } from "../i18n";

const STANDARDBEGRUENDUNG = /^(?:Valuation policy|Bewertungsrichtlinie) v(\d+)$/;

/** Automatisch gesetzte Begründung („Bewertungsrichtlinie vN“), sonst `null`. Erkannt in beiden Sprachen, auch ohne bekannte Version. */
export function standardbegruendungVersion(text: string | null | undefined): number | null {
  const treffer = STANDARDBEGRUENDUNG.exec(text ?? "");
  return treffer ? Number(treffer[1]) : null;
}

/** Begründung in der Oberflächensprache; selbst erfasste Texte bleiben unverändert. */
export function begruendungAnzeigen(text: string | null, version: number | undefined, t: Texte, sprache: Sprache) {
  const automatisch = standardbegruendungVersion(text);
  if (automatisch !== null && (version === undefined || version === automatisch)) {
    return t.bewertungen.richtlinie.standardbegruendung(automatisch);
  }
  const fortgeschrieben = /^Fortgeschrieben vom (\d{4}-\d{2}-\d{2})( \(keine Runde mit Anteilen des Fonds\))?$/.exec(text ?? "");
  return fortgeschrieben
    ? t.runde.fortgeschriebenAm(formatDatum(fortgeschrieben[1]!, sprache), Boolean(fortgeschrieben[2]))
    : text ?? t.gemeinsam.keinWert;
}
