import type { KennzahlTyp } from "./abfrage";
import type { ExterneSprache } from "./texte";

export type WertFehler = "betrag" | "zahl" | "jaNein" | "text" | "wert" | "mehrdeutig";

const BETRAG = /^-?\d{1,16}(\.\d{1,2})?$/;
const ZAHL = /^-?\d{1,16}(\.\d{1,4})?$/;

/**
 * Eingabe einer Person als kanonischer Text für die API. Deutsch: Dezimalkomma (Punkte nur als Tausendertrenner, wenn ein Komma folgt),
 * Englisch: Dezimalpunkt (Kommas nur als Tausendertrenner). Eindeutig gruppierte Ganzzahlen („1.720.000“ auf Deutsch) sind zulässig; ein einzelner Punkt vor drei Ziffern („1.234“) ist mehrdeutig und wird abgelehnt statt geraten.
 */
export function parseWert(typ: KennzahlTyp, roh: string, sprache: ExterneSprache): { wert: string } | { fehler: WertFehler } {
  const eingabe = roh.trim();
  if (typ === "ja_nein") return eingabe === "ja" || eingabe === "nein" ? { wert: eingabe } : { fehler: "jaNein" };
  if (typ === "text") return eingabe.length === 0 || eingabe.length > 2000 ? { fehler: "text" } : { wert: eingabe };
  const fehler: WertFehler = typ === "betrag" ? "betrag" : "zahl";
  let zahl = eingabe.replace(/[\s\u00a0\u202f]/g, "");
  if (sprache === "de") {
    if (zahl.includes(",")) {
      if (!/^-?\d{1,3}(\.\d{3})*,\d+$|^-?\d+,\d+$/.test(zahl)) return { fehler };
      zahl = zahl.replace(/\./g, "").replace(",", ".");
    } else if (/^-?\d{1,3}\.\d{3}$/.test(zahl)) return { fehler: "mehrdeutig" };
    else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(zahl)) zahl = zahl.replace(/\./g, "");
  } else if (zahl.includes(",")) {
    if (!/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(zahl)) return { fehler };
    zahl = zahl.replace(/,/g, "");
  }
  if (!(typ === "betrag" ? BETRAG : ZAHL).test(zahl)) return { fehler };
  return { wert: zahl };
}

