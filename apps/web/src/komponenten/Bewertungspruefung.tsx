import { lazy, Suspense, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, Seitenpanel, Textbereich, formatDatum } from "@carraway/ui";
import { type RundeDetail, schluessel } from "../api/abfragen";
import { api } from "../api/client";
import { auspackenPortfolio } from "../api/abbildung-portfolio";
import { useSprache, useT } from "../i18n";
import { betragRegel } from "../lib/feldpruefung";
import { formatBetragCent } from "../lib/zahl";
import { BetragFeld } from "./BetragFeld";
import { FehlerHinweis } from "./FehlerHinweis";
import { betragFuerFeld, betragOderNichts, useFormular } from "./formular";
import { firmaZiel } from "../lib/firma";

const WertberichtigungDialog = lazy(() => import("./WertberichtigungDialog").then((m) => ({ default: m.WertberichtigungDialog })));
type Pruefung = NonNullable<RundeDetail["pruefung"]>;
export type Pruefposition = Pruefung["positionen"][number];

export function Bewertungspruefung({ pruefung, rundeId, stichtag, darfBearbeiten }: {
  pruefung: Pruefung; rundeId: string; stichtag: string; darfBearbeiten: boolean;
}) {
  const sprache = useSprache();
  const w = useT().bewertungen.pruefung;
  const [dialog, setDialog] = useState<{ art: "memo" | "hgb"; position: Pruefposition } | null>(null);
  const betrag = (wert: string | null) => wert === null ? "—" : formatBetragCent(wert, sprache, pruefung.waehrung);
  const navHinweis = pruefung.navFehlt ? w.navFehlt : pruefung.navNichtPositiv ? w.navNichtPositiv : w.fairValueFehlt;
  const datum = (wert: string) => formatDatum(wert, sprache);
  const gruende = {
    fair_value_missing: w.fair_value_missing,
    no_discount_or_down_round: w.no_discount_or_down_round,
    impairment_proposed: w.impairment_proposed,
    reversal_proposed: w.reversal_proposed,
    no_adjustment: w.no_adjustment,
  };
  return (
    <section className="app-bewertungspruefung" aria-labelledby={`bewertungspruefung-${rundeId}`}>
      <h3 id={`bewertungspruefung-${rundeId}`} className="app-gruppen-titel">
        {pruefung.jahresende ? w.jahresende : w.halbjahr}
      </h3>
      <p className="app-leer-text">{w.schwellen(pruefung.pruefschwellen.begruendungMonate, pruefung.pruefschwellen.grossProzent, pruefung.pruefschwellen.grossMonate)}</p>
      {pruefung.navFehlt || pruefung.navNichtPositiv ? <p className="app-leer-text">{w.navAnteil} · {navHinweis}</p> : null}
      {pruefung.positionen.length === 0 ? <p>{w.keinePosition}</p> : null}
      {pruefung.positionen.map((x) => (
        <details key={x.beteiligungId}>
          <summary>
            {x.organisation}
            {x.grossePosition ? ` · ${w.grossePosition}` : ""}
            {pruefung.pruefpflicht && x.aktiv && x.begruendungNoetig && !x.memo?.begruendung ? ` · ${w.begruendungFehlt}` : ""}
            {!x.memo?.notiz ? ` · ${w.memoFehlt}` : ""}
            {x.hgb?.betrag ? ` · ${gruende[x.hgb.grund]}` : ""}
          </summary>
          <div className="app-bewertungspruefung__details">
            <dl className="app-fakten">
              <div><dt>{w.fairValue}</dt><dd>{betrag(x.fairValue)}</dd></div>
              <div><dt>{w.navAnteil}</dt><dd>{x.navAnteil === null ? navHinweis : `${x.navAnteil} %`}</dd></div>
              <div><dt>{w.letzteRunde}</dt><dd>{x.letzteFinanzierungsrunde ? datum(x.letzteFinanzierungsrunde) : "—"}</dd></div>

              {x.hgb ? <>
                <div><dt>{w.buchwert}</dt><dd>{betrag(x.hgb.buchwert)}</dd></div>
                <div><dt>{w.anschaffungskosten}</dt><dd>{betrag(x.hgb.anschaffungskosten)}</dd></div>
                <div><dt>{w.nebenkostenErgaenzt}</dt><dd>{betrag(x.memo?.nebenkosten ?? null)}</dd></div>
                <div><dt>{w.hgb}</dt>
                  <dd>{gruende[x.hgb.grund]}{x.hgb.betrag ? ` · ${betrag(x.hgb.betrag)}` : ""}</dd></div>
              </> : null}
            </dl>
            <dl className="app-bewertungspruefung__memo">
              <div><dt>{w.memo}</dt><dd>{x.memo?.notiz || "—"}</dd></div>
              {x.memo?.begruendung ? <div><dt>{w.begruendung}</dt><dd>{x.memo.begruendung}</dd></div> : null}
            </dl>
            {x.vergleiche.length ? <>
              <h4>{w.rueckvergleich}</h4>
              <ul className="app-liste-klein">{x.vergleiche.map((v, i) => <li key={i}>
                {v.art === "exit" ? w.exit : w.runde} {datum(v.datum)} · {betrag(v.neuerWert)}
                {" · "}{w.vergleichswert} {betrag(v.vergleichswert)}
                {v.bewertungsdatum ? ` (${datum(v.bewertungsdatum)})` : ""}
                {" · "}{w.differenz} {betrag(v.differenz)}
              </li>)}</ul>
            </> : null}
            <div className="app-knoepfe">
              <Link {...firmaZiel({ beteiligungId: x.beteiligungId, organisationId: x.organisationId, fondsId: pruefung.fondsId }, { stichtag })}>{w.beteiligungOeffnen}</Link>
              {darfBearbeiten ? <Button variante="sekundaer" onClick={() => setDialog({ art: "memo", position: x })}>{w.memoBearbeiten}</Button> : null}
              {darfBearbeiten && x.hgb?.betrag ? <Button variante="sekundaer" onClick={() => setDialog({ art: "hgb", position: x })}>{w.wertberichtigungVorbereiten}</Button> : null}
            </div>
          </div>
        </details>
      ))}
      {dialog?.art === "memo" ? <Memo rundeId={rundeId} x={dialog.position} jahresende={pruefung.jahresende} pruefpflicht={pruefung.pruefpflicht} onSchliessen={() => setDialog(null)} /> : null}
      {dialog?.art === "hgb" && dialog.position.hgb?.betrag ? <Suspense fallback={null}>
        <WertberichtigungDialog beteiligungId={dialog.position.beteiligungId} onSchliessen={() => setDialog(null)} vorschlag={{
          valuta: stichtag, betrag: dialog.position.hgb.betrag, instrumentId: dialog.position.instrumentId,
          begruendung: `${gruende[dialog.position.hgb.grund]} · ${datum(stichtag)}`,
        }} />
      </Suspense> : null}
    </section>
  );
}

export function Memo({ rundeId, x, jahresende, pruefpflicht, onSchliessen }: { rundeId: string; x: Pruefposition; jahresende: boolean; pruefpflicht: boolean; onSchliessen: () => void }) {
  const sprache = useSprache();
  const w = useT().bewertungen.pruefung;
  const client = useQueryClient();
  const { werte, feld, pruefeAlle } = useFormular({
    notiz: x.memo?.notiz ?? "", begruendung: x.memo?.begruendung ?? "", nebenkosten: betragFuerFeld(x.memo?.nebenkosten),
  }, { nebenkosten: betragRegel({ vorzeichen: "nichtNegativ" }) });
  const speichern = useMutation({
    mutationFn: () => auspackenPortfolio(api.api.v1["valuation-rounds"][":id"].memos[":investmentId"].$put, {
      param: { id: rundeId, beteiligungId: x.beteiligungId },
      json: { notiz: werte.notiz, begruendung: werte.begruendung, nebenkosten: betragOderNichts(werte.nebenkosten, sprache) ?? null },
    }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: schluessel.runden });
      await client.invalidateQueries({ queryKey: ["portfolio"] });
      onSchliessen();
    },
  });
  return (
    <Seitenpanel titel={w.memo} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-bewertungspruefung-1" beschaeftigt={speichern.isPending}>{w.memoSpeichern}</Button>}>
      <form id="panel-bewertungspruefung-1" className="app-formular" onSubmit={(e) => { e.preventDefault(); if (pruefeAlle()) speichern.mutate(); }}>
        <FehlerHinweis fehler={speichern.error} />
        <Textbereich label={w.memo} maxLength={500} {...feld("notiz")} />
        <Textbereich label={w.begruendungFeld} maxLength={3000} {...feld("begruendung")}
          hilfe={pruefpflicht && x.begruendungNoetig && x.aktiv ? w.begruendungHilfe : undefined} />
        {jahresende ? <BetragFeld label={w.nebenkostenFeld} {...feld("nebenkosten")}
          hilfe={w.nebenkostenHilfe} /> : null}
        
      </form>
    </Seitenpanel>
  );
}
