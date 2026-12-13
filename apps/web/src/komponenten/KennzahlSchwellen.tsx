import { useState } from "react";
import { Auswahl, Button, Feld, Seitenpanel } from "@carraway/ui";
import { useSchwellenSetzen, type Reihe, type Schwellen } from "../api/kennzahlen";
import { parseWert } from "../extern/wert-eingabe";
import { wertFuerFeld } from "../extern/abfrage";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { kennzahlName, type Periodenart } from "../lib/kennzahlen";
import { FehlerHinweis } from "./FehlerHinweis";

const perioden = { monat: "month", quartal: "quarter", jahr: "year" } as const;

export function SchwellenFelder({ regel, bezug, onChange }: { regel: Schwellen | null; bezug: Periodenart; onChange: (neu: Schwellen | null) => void }) {
  const { schwellen: k, zeitraumArt } = useT().kennzahlen;
  return (
    <>
      <Auswahl label={k.richtung} value={regel?.direction ?? ""} onChange={(e) => {
        const direction = e.target.value;
        onChange(direction === "higher" || direction === "lower" ? { warning: null, critical: null, referencePeriod: perioden[bezug], ...regel, direction } : null);
      }}>
        <option value="">{k.aus}</option>
        <option value="higher">{k.hoeher}</option>
        <option value="lower">{k.niedriger}</option>
      </Auswahl>
      {regel ? (
        <>
          <Auswahl label={k.bezugsperiode} value={regel.referencePeriod ?? perioden[bezug]} onChange={(e) => {
            const period = e.target.value;
            if (period === "month" || period === "quarter" || period === "year") onChange({ ...regel, referencePeriod: period });
          }}>
            {Object.entries(perioden).map(([art, value]) => <option key={art} value={value}>{aufzaehlung(zeitraumArt, art)}</option>)}
          </Auswahl>
          <Feld label={k.warnung} inputMode="decimal" maxLength={40} value={regel.warning ?? ""} onChange={(e) => onChange({ ...regel, warning: e.target.value || null })} />
          <Feld label={k.kritisch} inputMode="decimal" maxLength={40} value={regel.critical ?? ""} onChange={(e) => onChange({ ...regel, critical: e.target.value || null })} hilfe={k.grenzenHilfe} />
        </>
      ) : null}
    </>
  );
}

export function lokaleSchwellen(regel: Schwellen | null | undefined, sprache: ReturnType<typeof useSprache>) {
  if (!regel) return null;
  const lokal = (wert: string | null) => wert === null ? null : wertFuerFeld("zahl", wert, sprache);
  return { ...regel, warning: lokal(regel.warning), critical: lokal(regel.critical) };
}

export function normalisiereSchwellen(regel: Schwellen | null, sprache: ReturnType<typeof useSprache>) {
  if (!regel) return { regel: null };
  const parse = (wert: string | null) => wert?.trim() ? parseWert("zahl", wert, sprache) : { wert: null };
  const warning = parse(regel.warning);
  const critical = parse(regel.critical);
  if ("fehler" in warning || "fehler" in critical) return { fehler: true } as const;
  return { regel: { ...regel, warning: warning.wert, critical: critical.wert } };
}

export function SchwellenDialog({ id, reihe, onSchliessen }: { id: string; reihe: Reihe; onSchliessen: () => void }) {
  const sprache = useSprache();
  const { schwellen: k, zeitraumArt } = useT().kennzahlen;
  const speichern = useSchwellenSetzen(id, reihe.schluessel);
  const [erben, setErben] = useState(!reihe.thresholdOverride);
  const [regel, setRegel] = useState(() => lokaleSchwellen(reihe.thresholdOverride ? reihe.thresholdOverride.configuration : reihe.thresholds, sprache));
  const [fehler, setFehler] = useState(false);
  const katalog = lokaleSchwellen(reihe.thresholds, sprache);
  const katalogPeriode = Object.entries(perioden).find(([, periode]) => periode === katalog?.referencePeriod)?.[0] ?? reihe.periodizitaet;
  const name = kennzahlName(reihe, sprache);
  return (
    <Seitenpanel titel={k.fuer(name)} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-kennzahlschwellen-1" beschaeftigt={speichern.isPending}>{k.speichern}</Button>}>
      <h2 className="cw-t-untertitel">{k.fuer(name)}</h2>
      <p className="app-leer-text">
        {k.standard}{katalog ? ` · ${aufzaehlung(zeitraumArt, katalogPeriode)} · ${katalog.direction === "higher" ? k.hoeher : k.niedriger} · ${k.warnung} ${katalog.warning ?? "–"} · ${k.kritisch} ${katalog.critical ?? "–"}` : ` · ${k.aus}`}
      </p>
      <form id="panel-kennzahlschwellen-1" className="app-formular" onSubmit={(e) => {
        e.preventDefault();
        const eingabe = normalisiereSchwellen(erben ? null : regel, sprache);
        if ("fehler" in eingabe) { setFehler(true); return; }
        setFehler(false);
        speichern.mutate(erben ? null : { configuration: eingabe.regel }, { onSuccess: onSchliessen });
      }}>
        <Auswahl label={k.titel} value={erben ? "standard" : "eigen"} onChange={(e) => setErben(e.target.value === "standard")}>
          <option value="standard">{k.standard}</option>
          <option value="eigen">{k.eigen}</option>
        </Auswahl>
        {!erben ? <SchwellenFelder regel={regel} bezug={reihe.periodizitaet} onChange={setRegel} /> : null}
        {fehler ? <p role="alert">{k.zahlErwartet}</p> : null}
        {speichern.error ? <FehlerHinweis fehler={speichern.error} /> : null}
        
      </form>
    </Seitenpanel>
  );
}
