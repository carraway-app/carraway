import { useId, type ReactNode } from "react";

interface Auswahlkarte<Wert extends string> {
  wert: Wert;
  label: ReactNode;
  hilfe?: ReactNode;
}

/** Native Radio-Gruppe für Alternativen, die jeweils eine kurze Erklärung brauchen. */
export function Auswahlkarten<Wert extends string>({ label, value, optionen, onChange }: {
  label: string;
  value: Wert;
  optionen: readonly Auswahlkarte<Wert>[];
  onChange: (wert: Wert) => void;
}) {
  const name = useId();
  return <fieldset className="cw-auswahlkarten">
    <legend className="cw-nur-lesen">{label}</legend>
    <div className="cw-auswahlkarten__raster">
      {optionen.map((o, index) => {
        const hilfe = o.hilfe ? name + "-hilfe-" + index : undefined;
        return <label key={o.wert} className="cw-auswahlkarten__wahl">
          <input type="radio" name={name} value={o.wert} checked={value === o.wert}
            aria-describedby={hilfe} onChange={() => onChange(o.wert)} />
          <span>
            <strong>{o.label}</strong>
            {hilfe && <small id={hilfe}>{o.hilfe}</small>}
          </span>
        </label>;
      })}
    </div>
  </fieldset>;
}
