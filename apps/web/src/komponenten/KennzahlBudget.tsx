import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Auswahl, Button, Feld, Seitenpanel, Status, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { budgetDetail, budgetListe, budgetVorlageUrl, useBudgetEntwurf, useBudgetPruefen, useBudgetVorschau, type BudgetVorschau, type BudgetVersion } from "../api/budgets";
import { dokumentDateiUrl } from "../api/dokumente";
import { useSprache, useT } from "../i18n";
import { kennzahlName, periodeKurz } from "../lib/kennzahlen";
import { FehlerHinweis } from "./FehlerHinweis";
import { Skelettzeilen } from "./Skelett";

export function KennzahlBudget({ id, hochladen, pruefen, schliessen }: { id: string; hochladen: boolean; pruefen: boolean; schliessen: () => void }) {
  const b = useT().kennzahlen.budget;
  const sprache = useSprache();
  const liste = useQuery(budgetListe(id));
  const entwurf = useBudgetEntwurf(id);
  const [detail, setDetail] = useState<string | null>(null);
  const spalten: TabelleSpalte<BudgetVersion>[] = [
    { schluessel: "version", kopf: b.version, zelle: (r) => r.version },
    { schluessel: "titel", kopf: b.name, zelle: (r) => <Button variante="ruhig" onClick={() => setDetail(r.id)}>{r.title}</Button> },
    { schluessel: "status", kopf: b.stand, zelle: (r) => <Status variante={r.status === "confirmed" ? "freigegeben" : r.status === "discarded" ? "fehlt" : "entwurf"}>{b.status[r.status]}</Status> },
    { schluessel: "datum", kopf: b.erstellt, zelle: (r) => formatDatum(r.createdAt.slice(0, 10), sprache) },
    { schluessel: "werte", kopf: b.werte, zahl: true, zelle: (r) => r.count },
    { schluessel: "datei", kopf: b.beleg, zelle: (r) => r.documentId ? <a href={dokumentDateiUrl(r.documentId)} download>{r.fileName}</a> : "–" },
  ];
  return (
    <Seitenpanel titel={b.titel} onSchliessen={schliessen}>
      <h2 className="cw-t-untertitel">{b.titel}</h2>
      {detail ? (
        <BudgetDetails id={id} budgetId={detail} pruefen={pruefen} zurueck={() => setDetail(null)} />
      ) : (
        <>
          {liste.isPending ? <Skelettzeilen anzahl={3} /> : null}
          {liste.error ? <FehlerHinweis fehler={liste.error} /> : null}
          {liste.data ? (
            <Tabelle beschriftung={b.fassungen} dicht zeilen={liste.data} spalten={spalten} zeilenSchluessel={(r) => r.id} leer={b.keine} />
          ) : null}
          {hochladen && liste.data && !liste.data.some((r) => r.status === "draft") ?
            <BudgetUpload id={id} entwurf={entwurf} onFertig={(fassungId) => setDetail(fassungId)} /> : null}
        </>
      )}
    </Seitenpanel>
  );
}

function BudgetUpload({ id, entwurf, onFertig }: { id: string; entwurf: ReturnType<typeof useBudgetEntwurf>; onFertig: (id: string) => void }) {
  const b = useT().kennzahlen.budget;
  const sprache = useSprache();
  const [jahr, setJahr] = useState(String(new Date().getFullYear()));
  const [art, setArt] = useState<"month" | "quarter" | "year">("quarter");
  const [datei, setDatei] = useState<File | null>(null);
  const [titel, setTitel] = useState("");
  const vorschau = useBudgetVorschau(id);
  const beschaeftigt = vorschau.isPending || entwurf.isPending;
  const vorlageGueltig = /^\d{4}$/.test(jahr) && Number(jahr) >= 1900 && Number(jahr) <= 2200;
  const ergebnis = vorschau.data;

  return (
    <section>
      <h2 className="cw-t-untertitel">{b.upload}</h2>
      <form className="app-formular" onSubmit={(e) => {
        e.preventDefault();
        if (datei) vorschau.mutate(datei);
      }}>
        <div className="app-kz-filter">
          <Feld label={b.jahr} type="number" min={1900} max={2200} value={jahr} onChange={(e) => setJahr(e.target.value)} />
          <Auswahl label={b.perioden} value={art} onChange={(e) => setArt(e.target.value as typeof art)}>
            <option value="month">{b.monat}</option>
            <option value="quarter">{b.quartal}</option>
            <option value="year">{b.jahr}</option>
          </Auswahl>
          {vorlageGueltig ? <a href={budgetVorlageUrl(id, Number(jahr), art, sprache)} download>{b.vorlage}</a> : null}
        </div>
        <Feld label={b.datei} type="file" accept=".xlsx,.csv" hilfe={b.hilfe} onChange={(e) => {
          const neu = e.target.files?.[0] ?? null;
          setDatei(neu);
          setTitel(neu?.name.replace(/\.[^.]+$/, "").slice(0, 120) ?? "");
          vorschau.reset();
          entwurf.reset();
        }} disabled={beschaeftigt} />
        {vorschau.error ? <FehlerHinweis fehler={vorschau.error} /> : null}
        <Button type="submit" variante="sekundaer" beschaeftigt={beschaeftigt} disabled={!datei}>{b.vorschau}</Button>
      </form>
      {ergebnis ? (
        <section>
          <h3 className="cw-t-untertitel">{b.vorschau}</h3>
          <p role="status">{b.ergebnis(ergebnis.values.length, ergebnis.issues.filter((f) => f.severity === "error").length, ergebnis.issues.filter((f) => f.severity === "warning").length)}</p>
          {ergebnis.issues.length ? (
            <ul className="app-kz-befunde" tabIndex={0} aria-label={b.befundliste}>{ergebnis.issues.map((f, index) => (
              <li key={index}><strong>{f.severity === "error" ? b.fehler : b.warnung}</strong> {f.row !== null ? b.position(f.row, f.column) : ""} {b.befunde[f.code]}</li>
            ))}</ul>
          ) : null}
          {ergebnis.values.length ? <BudgetWerte werte={ergebnis.values} /> : null}
          {entwurf.error ? <FehlerHinweis fehler={entwurf.error} /> : null}
          {ergebnis.digest && datei ? (
            <form className="app-formular" onSubmit={(e) => {
              e.preventDefault();
              if (ergebnis.digest) entwurf.mutate({ datei, title: titel, digest: ergebnis.digest }, { onSuccess: (r) => onFertig(r.id) });
            }}>
              <Feld label={b.name} value={titel} onChange={(e) => setTitel(e.target.value)} maxLength={120} required />
              <Button type="submit" beschaeftigt={beschaeftigt} disabled={!titel.trim()}>{b.entwurf}</Button>
            </form>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}

function BudgetDetails({ id, budgetId, pruefen, zurueck }: { id: string; budgetId: string; pruefen: boolean; zurueck: () => void }) {
  const b = useT().kennzahlen.budget;
  const sprache = useSprache();
  const detail = useQuery(budgetDetail(id, budgetId));
  const aktion = useBudgetPruefen(id, budgetId);
  const data = detail.data;
  return (
    <>
      <Button variante="ruhig" onClick={zurueck}>{b.zurueck}</Button>
      {detail.isPending ? <Skelettzeilen anzahl={3} /> : null}
      {detail.error ? <FehlerHinweis fehler={detail.error} /> : null}
      {data ? (
        <>
          <h2 className="cw-t-untertitel">{b.version} {data.version} · {data.title}</h2>
          <p role="status">{b.status[data.status]}{data.reviewedAt ? ` · ${formatDatum(data.reviewedAt.slice(0, 10), sprache)}` : ""}</p>
          <BudgetWerte werte={data.values} />
          {aktion.error ? <FehlerHinweis fehler={aktion.error} /> : null}
          {pruefen && data.status === "draft" ? (
            <>
              <p>{b.pruefhinweis}</p>
              <div className="app-zusammenhang">
                <Button beschaeftigt={aktion.isPending} onClick={() => aktion.mutate("confirmed")}>{b.bestaetigen}</Button>
                <Button variante="sekundaer" beschaeftigt={aktion.isPending} onClick={() => aktion.mutate("discarded")}>{b.verwerfen}</Button>
              </div>
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function BudgetWerte({ werte }: { werte: Pick<BudgetVorschau["values"][number], "key" | "nameDe" | "nameEn" | "unit" | "periodStart" | "periodEnd" | "value">[] }) {
  const k = useT().kennzahlen;
  const sprache = useSprache();
  return <Tabelle beschriftung={k.budget.werte} dicht zeilen={werte} zeilenSchluessel={(w) => `${w.key}|${w.periodStart}|${w.periodEnd}`}
    spalten={[
      { schluessel: "kennzahl", kopf: k.spalteKennzahl, zelle: (w) => <>{kennzahlName({ bezeichnungDe: w.nameDe, bezeichnungEn: w.nameEn }, sprache)} <span className="app-kz-einheit">{w.key}</span></> },
      { schluessel: "periode", kopf: k.felder.zeitraumArt, zelle: (w) => periodeKurz(w.periodStart, w.periodEnd) },
      { schluessel: "wert", kopf: k.planLinie, zahl: true, zelle: (w) => `${sprache === "de" ? w.value.replace(".", ",") : w.value} ${w.unit}` },
    ]} />;
}
