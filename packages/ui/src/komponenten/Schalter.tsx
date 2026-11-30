import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { klassen } from "../hilfen";

export interface SchalterProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role" | "children"> {
  label: ReactNode;
  zustand: string;
  hilfe?: ReactNode;
  zusatz?: ReactNode;
}

export function Schalter({ label, zustand, hilfe, zusatz, id, className, ...rest }: SchalterProps) {
  const erzeugt = useId();
  const feldId = id ?? erzeugt;
  return <div className={klassen("cw-feld", className)}>
    <div className="cw-feld__kopfzeile" hidden={!zusatz}>{zusatz}</div>
    <label className="cw-schalter" htmlFor={feldId}>
      <input {...rest} id={feldId} type="checkbox" role="switch" aria-labelledby={`${feldId}-label`} aria-describedby={hilfe ? `${feldId}-meldung` : undefined} />
      <span className="cw-schalter__spur" aria-hidden="true" />
      <span id={`${feldId}-label`}>{label}</span>
      <span className="cw-schalter__zustand" aria-hidden="true">{zustand}</span>
    </label>
    {hilfe && <div id={`${feldId}-meldung`} className="cw-feld__hilfe">{hilfe}</div>}
  </div>;
}
