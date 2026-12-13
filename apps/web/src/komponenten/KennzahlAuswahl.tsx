import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Feld, Hinweis } from "@carraway/ui";
import { kennzahlAuswahl, kennzahlKatalog, useAuswahlSetzen } from "../api/kennzahlen";
import { useSprache, useT } from "../i18n";
import { kennzahlName } from "../lib/kennzahlen";
import { KennzahlAuswahlliste } from "./KennzahlAuswahlliste";
import { FehlerHinweis } from "./FehlerHinweis";

/**
 * Auswahl der Kennzahlen, die ein Fonds von seinen Unternehmen anfordert (und im Quartalsbericht zeigt). Ändern dürfen Verwalter des Fonds;
 * alle anderen sehen die Auswahl nur. Die Kennzahlen kommen aus dem Katalog (Version, die heute gilt).
 */
export function KennzahlAuswahl({ fondsId, kannAendern }: { fondsId: string; kannAendern: boolean }) {
  const t = useT();
  const sprache = useSprache();
  const a = t.kennzahlen.auswahl;
  const k = t.kennzahlen.unternehmensAuswahl;
  const [suche, setSuche] = useState("");
  const { data: katalog } = useQuery(kennzahlKatalog());
  const { data: auswahl } = useQuery(kennzahlAuswahl(fondsId));
  const setzen = useAuswahlSetzen(fondsId);
  const [gewaehlt, setGewaehlt] = useState<string[] | null>(null);
  const [gespeichert, setGespeichert] = useState(false);
  const aktuell = auswahl?.map((z) => z.schluessel) ?? [];
  const liste = gewaehlt ?? aktuell;
  // Neue Daten vom Server (nach Speichern, Wechsel des Fonds) ersetzen die Eingabe.
  useEffect(() => {
    setGewaehlt(null);
  }, [fondsId, auswahl]);

  if (!katalog || !auswahl) return null;
  const veraltet = auswahl.filter((z) => !z.gueltig);

  function setzeAuswahl(keys: string[], angefordert: boolean) {
    const neu = new Set(liste);
    for (const key of keys) {
      if (angefordert) neu.add(key);
      else neu.delete(key);
    }
    setGespeichert(false);
    setGewaehlt([...neu]);
  }

  return (
    <section className="app-karte" aria-labelledby="kz-auswahl-titel">
      <h2 id="kz-auswahl-titel" className="cw-t-untertitel app-karte__titel">
        {a.titel}
      </h2>
      <p className="app-leer-text">{a.einleitung} {a.runwayHilfe}</p>
      {kannAendern ? null : <Hinweis>{a.keinRecht}</Hinweis>}
      <form className="app-formular"
        onSubmit={(e) => {
          e.preventDefault();
          // Reihenfolge wie im Katalog
          const reihenfolge = [...katalog.map((d) => d.schluessel), ...veraltet.map((z) => z.schluessel)];
          setzen.mutate(reihenfolge.filter((s) => liste.includes(s) && katalog.some((d) => d.schluessel === s)), { onSuccess: () => setGespeichert(true) });
        }}
      >
        <Feld label={k.suche} type="search" value={suche} onChange={(e) => setSuche(e.target.value)} />
        {kannAendern ? <div className="app-zusammenhang">
          <Button variante="sekundaer" beschaeftigt={setzen.isPending} onClick={() => setzeAuswahl(katalog.map((d) => d.schluessel), true)}>{k.alleAn}</Button>
          <Button variante="sekundaer" beschaeftigt={setzen.isPending} onClick={() => setzeAuswahl(katalog.map((d) => d.schluessel), false)}>{k.alleAus}</Button>
        </div> : null}
        <KennzahlAuswahlliste zeilen={katalog.filter((d) =>
          kennzahlName(d, sprache).toLocaleLowerCase(sprache).includes(suche.trim().toLocaleLowerCase(sprache))).map((d) => ({
          key: d.schluessel, name: kennzahlName(d, sprache), gruppe: d.kategorie, angefordert: liste.includes(d.schluessel),
          detail: d.einheit && d.typ !== "ja_nein" && d.typ !== "text" ? <span className="app-kz-einheit"> ({d.einheit})</span> : null,
        }))} bearbeitbar={kannAendern && !setzen.isPending} onAuswahl={setzeAuswahl} />
        {veraltet.map((z) => <p key={z.schluessel} className="app-leer-text">{kennzahlName(z.definition, sprache)} · {a.ausserKraft}</p>)}
        {kannAendern ? (
          <Button type="submit" beschaeftigt={setzen.isPending}>
            {a.speichern}
          </Button>
        ) : null}
        {gespeichert ? <p role="status">{a.gespeichert}</p> : null}
        {setzen.error ? <FehlerHinweis fehler={setzen.error} /> : null}
      </form>
    </section>
  );
}
