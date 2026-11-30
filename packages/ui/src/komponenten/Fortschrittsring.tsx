import { klassen } from "../hilfen";

export interface FortschrittsringProps {
  wert: number;
  max: number;
  /** Pixel, Standard 20. */
  groesse?: number;
  /** Text für Screenreader, zum Beispiel „3 von 5 erledigt“; der Ring allein ist nie die einzige Angabe. */
  "aria-label": string;
  className?: string;
}

/** Kleiner Ring für einen Anteil. Der Wert steht zusätzlich als Text (`aria-valuetext`), die Farbe trägt nie allein die Angabe. */
export function Fortschrittsring({ wert, max, groesse = 20, "aria-label": label, className }: FortschrittsringProps) {
  const r = 8;
  const umfang = 2 * Math.PI * r;
  const anteil = max <= 0 ? 0 : Math.min(1, Math.max(0, wert / max));
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(max, Math.max(0, wert))} aria-valuetext={label} className={klassen("cw-ring", anteil >= 1 && "cw-ring--voll", className)}>
      <svg width={groesse} height={groesse} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle className="cw-ring__spur" cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" />
        <circle className="cw-ring__wert" cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${anteil * umfang} ${umfang}`} transform="rotate(-90 10 10)" />
      </svg>
    </span>
  );
}
