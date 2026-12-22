import { formatBetrag } from "@carraway/ui";
import { useSprache } from "../i18n";
import { formatBetragCent } from "../lib/zahl";

export { kopfzahl, kurzeReihe } from "../lib/kopfzahl";

/** Gerundeter Betrag (ganze Währungseinheiten, mit `kurz` in Millionen); der genaue Wert steht im Titel. */
export function Betrag({ wert, waehrung, kurz }: { wert: string | number; waehrung?: string | undefined; kurz?: boolean | undefined }) {
  const sprache = useSprache();
  return <span title={formatBetragCent(wert, sprache, waehrung)}>{formatBetrag(wert, sprache, { kompakt: Boolean(kurz), ...(waehrung ? { waehrung } : {}) })}</span>;
}
