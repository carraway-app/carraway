import { useId, useState, type ReactNode } from "react";
import { CaretDownIcon } from "../icons/CaretDown";
import { Button } from "./Button";

/** Einzeln bedienbarer Formularabschnitt. Eingaben bleiben beim Schließen erhalten. */
export function KlappAbschnitt({ titel, children }: {
  titel: ReactNode; children: ReactNode;
}) {
  const [offen, setOffen] = useState(false);
  const id = useId();
  return <div className="cw-klappabschnitt">
    <h3>
      <Button id={id} variante="ruhig" aria-expanded={offen} aria-controls={id + "-inhalt"} onClick={() => setOffen(!offen)}>
        {titel}<CaretDownIcon />
      </Button>
    </h3>
    <div hidden={!offen} role="group" aria-labelledby={id} id={id + "-inhalt"}>{children}</div>
  </div>;
}
