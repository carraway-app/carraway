import { Link } from "@tanstack/react-router";
import { Button, type MenueEintrag } from "@carraway/ui";
import { useT } from "../i18n";
import { periodeKurz, zeitraum } from "../lib/kennzahlen";
import { erreichteStufen, QUARTALSSTUFEN, type QuartalsSchritt } from "../lib/quartalsschritt";
import { Zeilenstand, type Quartalsablauf } from "./Quartalsschritte";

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
      <h2 id={titelId} className="cw-t-beschriftung app-quartalsband__titel">{b.titel(periodeKurz(quartal.beginn, quartal.ende))}</h2>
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
          <Zeilenstand z={z} />
        </span>
        {eintrag ? <NaechsterSchritt eintrag={eintrag} /> : <span className="app-leer-text">{b.keinSchritt}</span>}
        <Link to="/funds/$fundId/valuation-round" params={{ fundId: fondsId }} search={{ stichtag: datum }}>{b.imArbeitsraum}</Link>
      </div>
      {ablauf.dialogElement}
    </section>
  );
}
