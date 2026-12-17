import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, CaretDownIcon, CaretRightIcon, Leer, type StatusVariante } from "@carraway/ui";
import type { Deal } from "../api/abfragen";
import { crmBoard, crmGruppen, type AbfrageEingabe, type DealKartenstand, type Zeile } from "../api/crm";
import { useSprache, useT } from "../i18n";
import { DEALTYPEN, dealtypName, type Dealtyp } from "../lib/dealtyp";
import { Board, type BoardProps } from "./crm/Board";
import { mitBedingung } from "./crm/Gruppen";
import { FehlerHinweis } from "./FehlerHinweis";

const DEALTYPGRUPPEN = [...DEALTYPEN, null];
export type PipelineDealtyp = Dealtyp | null;
export const STATUS_VARIANTE: Record<Deal["status"], StatusVariante> = { offen: "pruefung", investiert: "freigegeben", abgesagt: "fehlt" };

interface ErgebnisProps {
  basis: AbfrageEingabe;
  gruppiert: boolean;
  bereit: boolean;
  board: Omit<BoardProps, "spalten" | "bezuege" | "beschriftung" | "onNeu" | "karte"> & {
    karte: (z: Zeile, bezuege: Record<string, string | null>, stand: DealKartenstand | undefined) => React.ReactNode;
  };
  onNeu?: (phase?: string, dealtyp?: PipelineDealtyp) => void;
  onListe: () => void;
}

export function DealPipelineErgebnisse(props: ErgebnisProps) {
  const { basis, gruppiert, bereit, board, onNeu, onListe } = props;
  const t = useT();
  const sprache = useSprache();
  const gruppenId = useId();
  const [geoeffnet, setGeoeffnet] = useState<Record<string, boolean>>({});
  const gruppen = useQuery({
    ...crmGruppen("deal", { suche: basis.suche, filter: basis.filter }, "dealtyp", []),
    enabled: gruppiert && bereit,
    placeholderData: undefined,
  });

  const ergebnis = (filter: AbfrageEingabe["filter"], typ?: PipelineDealtyp) => {
    const eingabe = { ...basis, filter };
    const gruppeName = typ === undefined ? undefined : dealtypName(typ, sprache);
    return <DealPipelineBoard
      basis={eingabe}
      label={gruppeName ? `${t.dealflow.board} · ${gruppeName}` : t.dealflow.board}
      gruppeName={gruppeName}
      board={board}
      onNeu={onNeu ? (phase) => onNeu(phase, typ) : undefined}
      onListe={onListe}
    />;
  };

  if (!bereit) return <PipelineLaden />;
  if (!gruppiert) return ergebnis(basis.filter);
  if (gruppen.isError) return <FehlerHinweis fehler={gruppen.error} />;
  if (!gruppen.data) return <PipelineLaden />;

  const anzahlNachTyp = new Map(gruppen.data.gruppen.map((g) => [g.wert, g.anzahl]));
  const standardGruppe = DEALTYPGRUPPEN.find((typ) => (anzahlNachTyp.get(typ) ?? 0) > 0);

  return (
    <div className="app-gruppen app-pipeline-gruppen">
      {DEALTYPGRUPPEN.map((typ) => {
        const key = typ ?? "ohne";
        const name = dealtypName(typ, sprache);
        const anzahl = anzahlNachTyp.get(typ) ?? 0;
        const offen = geoeffnet[key] ?? typ === standardGruppe;
        const id = `${gruppenId}-${key}`;
        return (
          <div className="app-gruppe-block" key={key}>
            <h2 className="app-gruppe-block__kopf">
              <button type="button" className="app-gruppe-block__knopf" aria-expanded={offen} aria-controls={id}
                aria-label={`${name} ${t.dealflow.etikett(anzahl)}`}
                onClick={() => setGeoeffnet((alt) => ({ ...alt, [key]: !offen }))}>
                {offen ? <CaretDownIcon /> : <CaretRightIcon />}
                <span className="app-gruppe-block__name">{name}</span>{" "}
                <span className="app-gruppe-block__anzahl">{anzahl}</span>
              </button>
            </h2>
            <div id={id} hidden={!offen}>
              {offen ? ergebnis(mitBedingung(basis.filter, typ
                ? { feld: "dealtyp", operator: "ist", wert: typ }
                : { feld: "dealtyp", operator: "leer" }), typ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DealPipelineBoard({ basis, label, gruppeName, board, onNeu, onListe }: {
  basis: AbfrageEingabe;
  label: string;
  gruppeName?: string;
  board: ErgebnisProps["board"];
  onNeu?: (phase?: string) => void;
  onListe: () => void;
}) {
  const t = useT();
  const abfrage = useQuery({ ...crmBoard("deal", basis, "phase", "ticket"), placeholderData: undefined });
  if (abfrage.isError) return <FehlerHinweis fehler={abfrage.error} />;
  if (!abfrage.data) return <PipelineLaden />;

  const { spalten, bezuege, dealKartenstand } = abfrage.data;
  const standJeDeal = new Map(dealKartenstand?.map((k) => [k.id, k]));
  const anzahl = spalten.reduce((summe, spalte) => summe + spalte.anzahl, 0);
  const ausserhalb = anzahl - spalten.reduce((summe, spalte) => summe + spalte.karten.length, 0);
  if (anzahl === 0 && !gruppeName) {
    return <Leer titel={t.dealflow.keineDeals} beschreibung={t.dealflow.keineDealsBeschreibung}
      aktion={onNeu ? <Button onClick={() => onNeu()}>{t.dealflow.neuerDeal}</Button> : undefined} />;
  }
  return (
    <div className="app-pipeline-board">
      <Board {...board} beschriftung={label} spaltenZusatz={gruppeName} spalten={spalten} bezuege={bezuege} onNeu={onNeu} karte={(z, bezuege) => board.karte(z, bezuege, standJeDeal.get(z.id))} />
      {ausserhalb > 0 ? <Button variante="ruhig" groesse="s" onClick={onListe}>{t.crm.pipelineKartenlimit(ausserhalb)}</Button> : null}
    </div>
  );
}

function PipelineLaden() {
  return <div aria-hidden="true">
    {Array.from({ length: 4 }, (_, i) => <div key={i} className="app-skelett app-skelett--zeile" />)}
  </div>;
}
