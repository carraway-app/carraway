import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, Status, formatDatum, type MenueEintrag } from "@carraway/ui";
import { fondsStammdaten } from "../api/fonds-stammdaten";
import { heuteIso } from "../api/datum";
import { useSprache, useT } from "../i18n";
import { periodeKurz, zeitraum } from "../lib/kennzahlen";
import { fristFuer, type FristSchritt } from "../lib/quartalsfrist";
import { erreichteStufen, QUARTALSSTUFEN, type QuartalsSchritt } from "../lib/quartalsschritt";
import { Zeilenstand, type Quartalsablauf } from "./Quartalsschritte";

/** Frist je Stufe des Bandes: Werte vorhanden und bestätigt zählen zur Datenfrist. */
const FRIST_JE_STUFE: readonly FristSchritt[] = ["daten", "daten", "bewertung", "freigabe", "meldung"];

/** Frist der aktuellen Stufe aus den Stammdaten des Fonds (Issue #683); ohne Frist oder ohne Zugriff auf die Stammdaten nichts. */
function StufenFrist({ fondsId, datum, stufe }: { fondsId: string; datum: string; stufe: number }) {
  const b = useT().runde.arbeitsraum.band;
  const sprache = useSprache();
  const fonds = useQuery({ ...fondsStammdaten(fondsId), enabled: stufe < FRIST_JE_STUFE.length });
  const frist = fristFuer(datum, fonds.data?.quartalsfristen, FRIST_JE_STUFE[stufe]!, heuteIso());
  if (!frist) return null;
  const text = b.frist(formatDatum(frist.faelligAm, sprache), frist.tage);
  return frist.tage < 0 ? <Status variante="fehlt">{text}</Status> : <span className="app-leer-text">{text}</span>;
}

/** Genau eine Aktion: der nächste Schritt als Knopf. */
export function NaechsterSchritt({ eintrag }: { eintrag: MenueEintrag | undefined }) {
  if (!eintrag) return null;
  return <Button variante="sekundaer" groesse="s" disabled={eintrag.deaktiviert ?? false} onClick={eintrag.onClick}>{eintrag.label}</Button>;
}

/**
 * Quartalsband der Beteiligung: fünf Stufen (Werte vorhanden, Werte bestätigt, Bewertet, Freigegeben, Im Meldelauf), der Stand in Worten und genau ein
 * nächster Schritt für die angemeldete Person. `datum` ist ein Quartalsende. Schritte in `umleiten` führen zu einer Stelle der Akte statt in einen
 * Dialog (zum Beispiel Bewerten zum Bogen im Abschnitt Wert). Weitere Schritte und alle Beteiligungen stehen im Bewertungsarbeitsraum.
 */
export function Quartalsband({ ablauf, fondsId, beteiligungId, datum, umleiten = {} }: {
  ablauf: Quartalsablauf; fondsId: string; beteiligungId: string; datum: string; umleiten?: Partial<Record<QuartalsSchritt, () => void>>;
}) {
  const t = useT();
  const b = t.runde.arbeitsraum.band;
  const z = ablauf.data?.zeilen.find((x) => x.beteiligungId === beteiligungId);
  // Ohne Zeile (Fehler, keine Rechte, nicht im Bestand zum Stichtag, ausgeschieden) zeigt die Beteiligung kein Band.
  if (!z) return null;
  const erreicht = erreichteStufen(z);
  const naechster = ablauf.naechster(z);
  const umleitung = naechster ? umleiten[naechster.schritt] : undefined;
  const eintrag = naechster ? (umleitung ? { ...naechster.eintrag, onClick: umleitung } : naechster.eintrag) : undefined;
  const titelId = `quartalsband-${beteiligungId}`;
  const jahr = Number(datum.slice(0, 4));
  const quartal = zeitraum("quartal", jahr, Math.ceil(Number(datum.slice(5, 7)) / 3));
  return (
    <section className="app-quartalsband" aria-labelledby={titelId}>
      <h2 id={titelId} className="app-quartalsband__titel">{b.titel(periodeKurz(quartal.beginn, quartal.ende))}</h2>
      {z.aktiv ? (
        // Die Stufen stehen in einer Zeile und scrollen bei schmaler Fläche waagerecht; der Fokus macht das auch mit der Tastatur möglich.
        <ol className="app-quartalsband__stufen" aria-label={b.beschriftung} tabIndex={0}>
          {QUARTALSSTUFEN.map((s, i) => (
            <li key={s} className={i < erreicht ? "app-quartalsband__stufe app-quartalsband__stufe--erledigt" : i === erreicht ? "app-quartalsband__stufe app-quartalsband__stufe--aktuell" : "app-quartalsband__stufe"}
              aria-current={i === erreicht ? "step" : undefined}>
              <span className="app-quartalsband__punkt" aria-hidden="true">{i < erreicht ? "✓" : i + 1}</span>
              {b.stufen[s]}
            </li>
          ))}
        </ol>
      ) : <p className="app-leer-text">{b.ausgeschieden}</p>}
      <div className="app-quartalsband__schritt">
        <span className="app-quartalsband__stand">
          {z.aktiv ? <span className="app-leer-text">{erreicht >= QUARTALSSTUFEN.length ? b.fertig : b.schritt(erreicht + 1, QUARTALSSTUFEN.length)}</span> : null}
          {z.aktiv && erreicht < QUARTALSSTUFEN.length ? <StufenFrist fondsId={fondsId} datum={datum} stufe={erreicht} /> : null}
          <Zeilenstand z={z} />
        </span>
        {eintrag ? <NaechsterSchritt eintrag={eintrag} /> : <span className="app-leer-text">{b.keinSchritt}</span>}
        <Link to="/funds/$fundId/valuation-round" params={{ fundId: fondsId }} search={{ stichtag: datum }}>{b.imArbeitsraum}</Link>
      </div>
      {ablauf.dialogElement}
    </section>
  );
}
