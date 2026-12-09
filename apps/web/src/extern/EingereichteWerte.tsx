import { bezeichnung, einheitAnzeige, type ExterneAbfrage, type KennzahlTyp } from "./abfrage";
import { EXTERN_TEXTE, type ExterneSprache } from "./texte";

const LOCALE: Record<ExterneSprache, string> = { de: "de-DE", en: "en-GB" };

/** Anzeige eines gespeicherten Wertes (nur lesen). */
function anzeigeWert(typ: KennzahlTyp, wert: string, sprache: ExterneSprache, ja: string, nein: string): string {
  if (typ === "ja_nein") return wert === "ja" ? ja : nein;
  if (typ === "text") return wert;
  const zahl = new Intl.NumberFormat(LOCALE[sprache], { minimumFractionDigits: typ === "betrag" ? 2 : 0, maximumFractionDigits: typ === "betrag" ? 2 : 4 }).format(wert as unknown as number);
  return typ === "prozent" ? (sprache === "de" ? `${zahl} %` : `${zahl}%`) : zahl;
}

export default function EingereichteWerte({ abfrage, sprache }: { abfrage: ExterneAbfrage; sprache: ExterneSprache }) {
  const t = EXTERN_TEXTE[sprache];
  return (
    <dl className="extern__lesen">
      {abfrage.kennzahlen.map((k) => (
        <div key={k.schluessel} className="extern__lesen-zeile">
          <dt>{t.wertLabel(bezeichnung(k, sprache), einheitAnzeige(k))}</dt>
          <dd>
            {k.wert === null ? t.keineAngabe : anzeigeWert(k.typ, k.wert, sprache, t.ja, t.nein)}
            {k.wert !== null && k.geschaetzt ? <span className="extern__klein"> ({t.geschaetztMarke})</span> : null}
            {k.quellenangabe ? <span className="extern__klein"> – {t.quelleLesen(k.quellenangabe)}</span> : null}
            {k.kommentar ? <span className="extern__klein"> – {k.kommentar}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
