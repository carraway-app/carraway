import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, Status, formatDatum, type MenueEintrag } from "@carraway/ui";
import { fondsStammdaten } from "../api/fonds-stammdaten";
import { heuteIso } from "../api/datum";
import { useSprache, useT } from "../i18n";
import { periodeKurz, zeitraum } from "../lib/kennzahlen";
import { useRechte } from "../lib/rechte";
import { fristFuer, type FristSchritt } from "../lib/quartalsfrist";
import { erreichteStufen, QUARTALSSTUFEN, type QuartalsSchritt } from "../lib/quartalsschritt";
import { type Quartalsablauf } from "./Quartalsschritte";

/** Frist je Stufe des Bandes: Werte vorhanden und bestätigt zählen zur Datenfrist. */
const FRIST_JE_STUFE: readonly FristSchritt[] = ["daten", "daten", "bewertung", "freigabe", "meldung"];
const ROLLE_JE_SCHRITT: Partial<Record<QuartalsSchritt, "bearbeiter" | "freigeber" | "verwalter">> = {
  abfragePruefen: "bearbeiter", bogenPruefen: "freigeber", freigeben: "freigeber", memo: "bearbeiter", bewerten: "bearbeiter", planen: "verwalter",
};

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
  const { darf } = useRechte();
  const mitMeldelauf = darf("betrachter", fondsId, "meldewesen");
  const z = ablauf.data?.zeilen.find((x) => x.beteiligungId === beteiligungId);
  // Ohne Zeile (Fehler, keine Rechte, nicht im Bestand zum Stichtag, ausgeschieden) zeigt die Beteiligung kein Band.
  if (!z) return null;
  const erreicht = erreichteStufen(z);
  const stufen = mitMeldelauf ? QUARTALSSTUFEN : QUARTALSSTUFEN.slice(0, -1);
  const naechster = ablauf.naechster(z);
  const umleitung = naechster ? umleiten[naechster.schritt] : undefined;
  const eintrag = naechster ? (umleitung ? { ...naechster.eintrag, onClick: umleitung } : naechster.eintrag) : undefined;
  const rolle = naechster && ROLLE_JE_SCHRITT[naechster.schritt];
  const stand = !mitMeldelauf && erreicht >= stufen.length ? b.bewertungFreigegeben : b.stand[erreicht] ?? b.stand[0]!;
  const satz = eintrag && rolle ? b.mitSchritt(stand, eintrag.label, t.rolle[rolle]!) : b.ohneSchritt(stand);
  const titelId = `quartalsband-${beteiligungId}`;
  const jahr = Number(datum.slice(0, 4));
  const quartal = zeitraum("quartal", jahr, Math.ceil(Number(datum.slice(5, 7)) / 3));
  return (
    <section className="app-quartalsband" aria-labelledby={titelId}>
      <h2 id={titelId} className="app-quartalsband__titel">{b.titel(periodeKurz(quartal.beginn, quartal.ende))}</h2>
      {z.aktiv ? (
        <ol className="app-quartalsband__stufen" aria-label={b.beschriftung}>
          {stufen.map((s, i) => (
            <li key={s} className={i < erreicht ? "app-quartalsband__stufe app-quartalsband__stufe--erledigt" : i === erreicht ? "app-quartalsband__stufe app-quartalsband__stufe--aktuell" : "app-quartalsband__stufe"}
              aria-current={i === erreicht ? "step" : undefined}>
              <span className="app-quartalsband__punkt" aria-hidden="true">{i < erreicht ? "✓" : i + 1}</span>
              {b.stufen[s]}
            </li>
          ))}
        </ol>
      ) : null}
      <p className="app-leer-text">{z.aktiv ? satz : b.ausgeschieden}</p>
      <div className="app-quartalsband__schritt">
        {z.aktiv && erreicht < stufen.length ? <StufenFrist fondsId={fondsId} datum={datum} stufe={erreicht} /> : null}
        {eintrag ? <NaechsterSchritt eintrag={eintrag} /> : null}
        <Link to="/funds/$fundId/valuation-round" params={{ fundId: fondsId }} search={{ stichtag: datum }}>{b.imArbeitsraum}</Link>
      </div>
      {ablauf.dialogElement}
    </section>
  );
}
