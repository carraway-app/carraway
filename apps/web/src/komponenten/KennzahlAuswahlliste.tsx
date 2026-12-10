import type { ReactNode } from "react";
import { Button, Formulargruppe, Kontrollfeld, Status } from "@carraway/ui";
import { aufzaehlung, useT } from "../i18n";

export interface AuswahlKennzahl {
  key: string;
  name: string;
  gruppe: string;
  angefordert: boolean;
  status?: string;
  detail?: ReactNode;
  veraltet?: boolean;
  zuruecksetzen?: () => void;
}

export function KennzahlAuswahlliste({ zeilen, bearbeitbar, onAuswahl }: {
  zeilen: AuswahlKennzahl[]; bearbeitbar: boolean; onAuswahl: (keys: string[], angefordert: boolean) => void;
}) {
  const t = useT().kennzahlen;
  const k = t.unternehmensAuswahl;
  const gruppen = new Map<string, AuswahlKennzahl[]>();
  for (const z of zeilen) {
    const gruppe = gruppen.get(z.gruppe) ?? [];
    gruppe.push(z);
    gruppen.set(z.gruppe, gruppe);
  }
  return <div className="app-kz-satz">
    {[...gruppen].map(([gruppe, eintraege]) => {
      const name = gruppe === "veraltet" ? t.auswahl.ausserKraft : aufzaehlung(t.kategorie, gruppe);
      const gueltige = eintraege.filter((z) => !z.veraltet).map((z) => z.key);
      return <Formulargruppe key={gruppe} className="app-kz-satz__gruppe">
        <legend>{name}</legend>
        {bearbeitbar && gueltige.length ? <div className="app-zusammenhang">
          <Button variante="ruhig" aria-label={k.gruppeAnfordern(name)} onClick={() => onAuswahl(gueltige, true)}>{k.gruppeAn}</Button>
          <Button variante="ruhig" aria-label={k.gruppeAbwaehlen(name)} onClick={() => onAuswahl(gueltige, false)}>{k.gruppeAus}</Button>
        </div> : null}
        <ul className="app-kz-satz__liste">
          {eintraege.map((z) => <li key={z.key} className="app-kz-satz__zeile">
            <label>
              <Kontrollfeld disabled={!bearbeitbar || z.veraltet} checked={z.angefordert} onChange={(e) => onAuswahl([z.key], e.target.checked)} />
              <span>{z.name}{z.detail}</span>
            </label>
            {z.status || z.zuruecksetzen ? <div className="app-zusammenhang">
              {z.status ? <Status variante="pruefung">{z.status}</Status> : null}
              {z.zuruecksetzen && bearbeitbar ? <Button variante="ruhig" aria-label={k.standardFuer(z.name)} onClick={z.zuruecksetzen}>{k.standardKurz}</Button> : null}
            </div> : null}
          </li>)}
        </ul>
      </Formulargruppe>;
    })}
  </div>;
}
