import { formatDatum, formatProzent } from "@carraway/ui";
import { useSprache, useT } from "../i18n";
import { anteilsbalken, type BalkenRunde } from "../lib/anteilsbalken";

const TEILE = ["fonds", "neu", "frueher", "uebrig"] as const;

/**
 * Anteile nach jeder Finanzierungsrunde als gestapelter Balken: dieser Fonds hervorgehoben, dann die neuen Investoren der Runde, frühere
 * Investoren und die übrigen Anteile. Jede Zeile nennt die Werte zusätzlich als Text; die Farben tragen keine Information allein.
 */
export function Anteilsbalken({ runden }: { runden: readonly BalkenRunde[] }) {
  const t = useT();
  const a = t.beteiligung.anteilsbalken;
  const sprache = useSprache();
  const balken = anteilsbalken(runden);
  if (balken.length === 0) return null;
  const prozent = (bruch: number) => formatProzent(bruch * 100, sprache, 1);
  return (
    <section className="app-karte app-anteilsbalken" aria-labelledby="anteilsbalken-titel">
      <h2 id="anteilsbalken-titel" className="cw-t-untertitel app-karte__titel">{a.titel}</h2>
      <p className="app-leer-text">{a.hinweis}</p>
      <ul className="app-anteilsbalken__liste">
        {balken.map((b) => (
          <li key={b.id} className="app-anteilsbalken__zeile">
            <span className="app-anteilsbalken__runde">
              {b.bezeichnung}
              <span className="app-zelle-zusatz">{formatDatum(b.datum, sprache)}</span>
            </span>
            <span className="app-anteilsbalken__balken" aria-hidden="true">
              {TEILE.map((teil) => (b[teil] > 0 ? <span key={teil} className={`app-anteilsbalken__teil app-anteilsbalken__teil--${teil}`} style={{ width: `${b[teil] * 100}%` }} /> : null))}
            </span>
            <span className="app-anteilsbalken__wert">{a.fondsWert(prozent(b.fonds))}</span>
            <span className="cw-nur-lesen">{a.beschreibung(prozent(b.neu), prozent(b.frueher), prozent(b.uebrig))}</span>
          </li>
        ))}
      </ul>
      <ul className="app-anteilsbalken__legende" aria-label={a.legende}>
        {TEILE.map((teil) => (
          <li key={teil}>
            <span className={`app-anteilsbalken__marke app-anteilsbalken__teil--${teil}`} aria-hidden="true" />
            {a.teile[teil]}
          </li>
        ))}
      </ul>
    </section>
  );
}
