import { formatBetrag } from "@carraway/ui";
import type { BeteiligungDetail } from "../../api/abfragen";
import { aufzaehlung, type useSprache, type useT } from "../../i18n";
import type { ZeitliniePunkt } from "../zeitlinie/Zeitlinie";

/** Werte aus dem Bewertungsverlauf zum Stichtag der Akte. */
export function wertPunkte(d: BeteiligungDetail, t: ReturnType<typeof useT>, sprache: ReturnType<typeof useSprache>): ZeitliniePunkt[] {
  return d.bewertungsverlauf
    .filter((w) => w.stichtag <= d.stichtag)
    .map((w) => ({
      datum: w.stichtag,
      wert: Number(w.wert),
      text: formatBetrag(w.wert, sprache, { waehrung: d.fonds.waehrung }),
      quelle: t.zeitlinie.quelleBewertung(aufzaehlung(t.bewertungMethode, w.methode)),
    }));
}
