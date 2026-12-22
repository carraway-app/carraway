import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Abschnitt, Auswahl, Button, Etikett, Hinweis, Randnotiz, Seitenraster, formatDatum } from "@carraway/ui";
import { useSprache, useT } from "../../i18n";
import { FehlerHinweis } from "../FehlerHinweis";
import { AktenZeitlinie } from "./AktenZeitlinie";
import { useEreignisse, type ChronikProps } from "./ereignisse";

export { CHRONIK_ARTEN, type AktenZiel, type ChronikArt, type ChronikProps, type ChronikZusatz } from "./ereignisse";

/**
 * Chronik der Position (Issue #616): alle Ereignisse aus den vorhandenen Abfragen der Akte in zeitlicher Folge, neueste zuerst. Jede Quelle lädt nur,
 * wenn die Akte ihre Sicht zeigt (`quellen`, aus den Rechten der Akte); damit sieht die Chronik nie mehr als die Akte selbst. Zahlungen, Bewertungen
 * und Runden kommen aus der Beteiligung zum Stichtag und Wissensstand. Die übrigen Quellen haben keinen Wissensstand: Mit Wissensstand fallen sie weg.
 * Das Änderungsprotokoll (`GET /changes?investmentId=`, Issue #713) verlangt wie die Route alle Bereiche am Fonds; es zeigt nur, wer wann was getan hat
 * (Aktion, Art des Datensatzes), nie die Werte. Mit Wissensstand erscheinen seine Zeilen bis zu diesem Zeitpunkt.
 * Reiter der Erweiterungen bringen eigene Quellen mit (`BeteiligungReiter.chronik`, `zusatz`); sie erscheinen nur, wenn die Akte den Reiter zeigt, ohne
 * Wissensstand und ohne Zwischenspeicher über die Ansicht hinaus.
 */

export function Chronik(props: ChronikProps) {
  const { d } = props;
  const t = useT();
  const c = t.tabs.chronik;
  const sprache = useSprache();
  const [filter, setFilter] = useState("");
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const { ereignisse, arten: vorhanden, artLabel, laedt, fehler, mitStand, protokollAbgeschnitten } = useEreignisse(props);
  const sichtbar = ereignisse.filter((e) => !filter || e.art === filter);

  const rand: ReactNode = <Randnotiz>{c.einleitung}</Randnotiz>;
  // Auswahl im Diagramm hebt den Eintrag der Liste hervor und holt ihn ins Bild, ohne den Fokus zu verschieben.
  const waehleImDiagramm = (schluessel: string) => {
    setGewaehlt(schluessel);
    document.getElementById(`ereignis-${schluessel}`)?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <>
    <AktenZeitlinie {...props} ohneStandHinweis gewaehlt={gewaehlt} onWahl={waehleImDiagramm} />
    <Seitenraster>
      <Abschnitt
        titel={t.tabs.chronik.titel}
        unterzeile={c.bis(formatDatum(d.stichtag, sprache))}
        rand={rand}
        aktionen={
          <Auswahl kompakt label={c.filter} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{c.alleArten}</option>
            {vorhanden.map((art) => (
              <option key={art} value={art}>
                {artLabel(art)}
              </option>
            ))}
          </Auswahl>
        }
      >
        {mitStand ? <Hinweis>{c.mitStand}</Hinweis> : null}
        {protokollAbgeschnitten ? <Hinweis>{c.protokollAbgeschnitten(protokollAbgeschnitten)}</Hinweis> : null}
        <FehlerHinweis fehler={fehler} />
        {laedt ? <p className="app-leer-text">{c.laedt}</p> : null}
        {!laedt && sichtbar.length === 0 ? <p className="app-leer-text">{c.leer}</p> : null}
        {sichtbar.length > 0 ? (
          <ol className="app-zeitstrahl" aria-label={c.titel}>
            {sichtbar.map((e) => (
              <li key={e.schluessel} id={`ereignis-${e.schluessel}`} className="app-zeitstrahl__eintrag" aria-current={e.schluessel === gewaehlt ? "true" : undefined}>
                <div className="app-zeitstrahl__kopf">
                  <Etikett>{artLabel(e.art)}</Etikett>
                  <time className="app-zahl" dateTime={e.datum}>
                    {formatDatum(e.datum, sprache)}
                  </time>
                </div>
                <p className="app-zeitstrahl__titel">
                  <Button variante="sekundaer" groesse="s" className="app-zeitstrahl__wahl" aria-pressed={e.schluessel === gewaehlt} onClick={() => setGewaehlt(e.schluessel)}>{e.titel}</Button>
                </p>
                {e.zusatz ? <p className="app-zeitstrahl__notiz">{e.zusatz}</p> : null}
                {e.link ? (
                  <p className="app-zeitstrahl__notiz">
                    <Link {...(e.link.ziel as { to: "/" })}>{e.link.label}</Link>
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : null}
      </Abschnitt>
    </Seitenraster>
    </>
  );
}
