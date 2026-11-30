import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { klassen } from "../hilfen";
import { OHNE_PASSWORTMANAGER } from "./ohnePasswortmanager";

export interface FeldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "children"> {
  label: ReactNode;
  hilfe?: ReactNode;
  /** Ergänzende Anzeige oder Aktion neben der Beschriftung. */
  zusatz?: ReactNode;
  einheit?: string;
  /** Fehlermeldung; ersetzt den Hilfetext und markiert das Feld als ungültig. */
  fehler?: ReactNode;
  /** Zahlenfeld in Mono mit festen Ziffernbreiten. */
  zahl?: boolean;
  /** Die Beschriftung bleibt für Screenreader erhalten, steht aber nicht sichtbar über dem Feld (für Werkzeugleisten). */
  labelVersteckt?: boolean;
  /** Niedriges Feld (28 px) für Werkzeugleisten. */
  kompakt?: boolean;
  /** Im Formularraster über zwei Spalten (lange Werte, Auswahl mit langen Optionen). */
  breit?: boolean;
  /**
   * Zugangsfeld (Anmeldung, Einrichtung, Passwort, zweiter Faktor): Passwortmanager dürfen es befüllen, `autoComplete` trägt das passende
   * Token (`username`, `current-password`, `new-password`, `one-time-code`). Ohne diese Angabe ist das Feld ein Fachfeld, das
   * Passwortmanager nicht anbieten (`autoComplete="off"` und die Ignore-Attribute der verbreiteten Passwortmanager).
   */
  zugang?: boolean;
}

export function Feld({ label, hilfe, zusatz, einheit, fehler, zahl, labelVersteckt, kompakt, breit, zugang, id, className, ...rest }: FeldProps) {
  const erzeugt = useId();
  const feldId = id ?? erzeugt;
  const meldung = fehler ?? hilfe;
  const meldungId = `${feldId}-meldung`;
  const ungueltig = fehler !== undefined && fehler !== null && fehler !== false;
  const beschriftung = (
    <label className={klassen("cw-feld__label", labelVersteckt && "cw-nur-lesen")} htmlFor={feldId}>
        {label}
      </label>
  );
  const eingabe = (
    <input
        {...(zugang ? {} : OHNE_PASSWORTMANAGER)}
        {...rest}
        id={feldId}
        className={klassen("cw-feld__eingabe", zahl && "cw-feld__eingabe--zahl")}
        aria-invalid={ungueltig || undefined}
        aria-describedby={[einheit && `${feldId}-einheit`, meldung && meldungId].filter(Boolean).join(" ") || undefined}
      />
  );
  return (
    <div className={klassen("cw-feld", ungueltig && "cw-feld--fehler", kompakt && "cw-feld--kompakt", breit && "cw-feld--breit", className)}>
      {zusatz ? <div className="cw-feld__kopfzeile">{beschriftung}{zusatz}</div> : beschriftung}

      {einheit ? <div className="cw-feld__einheit-position">
        {eingabe}<span id={`${feldId}-einheit`}>{einheit}</span>
      </div> : eingabe}
      {meldung ? (
        <div id={meldungId} className="cw-feld__hilfe">
          {meldung}
        </div>
      ) : null}
    </div>
  );
}
