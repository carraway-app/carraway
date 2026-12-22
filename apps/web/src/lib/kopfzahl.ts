import { formatBetrag, type Sprache } from "@carraway/ui";
import { formatBetragCent } from "./zahl";

/** Kopfzahlen einer Reihe werden nur gekürzt, wenn jede von null verschiedene mindestens eine Million ist; so mischt eine Reihe nie beides. */
export const kurzeReihe = (werte: (string | number | null | undefined)[]) => werte.every((w) => w === null || w === undefined || Number(w) === 0 || Math.abs(Number(w)) >= 1_000_000);

/** Kopfzahl für eine Kachel: `<Kennzahl {...kopfzahl(…)} />`. Der Wert bleibt Text, damit sich die Schrift an seine Länge anpasst. */
export const kopfzahl = (wert: string | number, sprache: Sprache, kurz: boolean, waehrung?: string) => ({
  wert: formatBetrag(wert, sprache, { kompakt: kurz, ...(waehrung ? { waehrung } : {}) }),
  genau: formatBetragCent(wert, sprache, waehrung),
});
