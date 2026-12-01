import { useState, type ReactNode } from "react";
import { Auswahl } from "@carraway/ui";
import { useT } from "../i18n";
import { Combobox, type SuchfeldTreffer } from "./Suchfeld";

const TREFFERGRENZE = 10;

interface ListenAuswahlProps {
  label: string;
  name?: string;
  eintraege: readonly SuchfeldTreffer[];
  wert: string;
  onWahl: (id: string) => void;
  leeroption?: string;
  hilfe?: ReactNode;
  fehler?: ReactNode;
}

/** Kurze Listen lassen sich direkt auswählen; lange Listen werden vor der Treffergrenze gefiltert. */
export function ListenAuswahl({ label, name, eintraege, wert, onWahl, leeroption, hilfe, fehler }: ListenAuswahlProps) {
  const a = useT().auswahl;
  const [text, setText] = useState("");
  const optionen = leeroption === undefined ? eintraege : [{ id: "", label: leeroption }, ...eintraege];
  if (optionen.length <= TREFFERGRENZE) {
    return (
      <Auswahl label={label} name={name} value={wert} onChange={(e) => onWahl(e.target.value)} hilfe={hilfe} fehler={fehler}>
        {optionen.map((o) => <option key={o.id} value={o.id}>{o.label}{o.info ? ` (${o.info})` : ""}</option>)}
      </Auswahl>
    );
  }
  const wahl = eintraege.find((o) => o.id === wert);
  const suchtext = wahl ? "" : text.trim().toLocaleLowerCase();
  const treffer = optionen.filter((o) => [o.label, o.info].some((teil) => teil?.toLocaleLowerCase().includes(suchtext))).slice(0, TREFFERGRENZE);
  return (
    <Combobox
      label={label}
      name={name}
      text={wahl ? [wahl.label, wahl.info].filter(Boolean).join(" · ") : text}
      hilfe={hilfe ?? a.listeFiltern}
      fehler={fehler}
      onText={(neu) => {
        setText(neu);
        onWahl("");
      }}
      onVerlassen={() => setText("")}
      optionen={treffer.map((o) => ({ ...o, wahl: () => { setText(""); onWahl(o.id); } }))}
      leerText={a.keine}
    />
  );
}
