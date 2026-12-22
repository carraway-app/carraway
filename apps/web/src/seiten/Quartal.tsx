import "./Arbeit.css";
import { useState, type ReactNode, lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Button, Feld, Fortschrittsring, Hinweis, Leer, Seitenkopf, Status, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { quartalStand, useAbfragenPlanen, useMeldelaeufeStarten, useSammelfreigabe, useWerteBestaetigen, type QuartalFonds, type QuartalStufen, type SammelAntwort } from "../api/quartal";
import { useRechte } from "../lib/rechte";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { Quartalsfeld } from "../komponenten/Quartalsfeld";
import { StichtagMenue } from "../komponenten/StichtagMenue";
import { letztesQuartalsende, quartalsendeBis } from "../lib/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";

/**
 * Quartal (Entscheidung 533): wie weit die Stufen des Quartalsabschlusses zum Stichtag sind, je Fonds und in Summe. Geschrieben wird nur über die Sammelaktionen. Jede Summe führt
 * auf die Liste über alle Fonds mit Stichtag und Status (dieselbe Zahl), jede Zelle auf die Seite des Fonds. Stufen ohne Bereich zeigen „–“.
 * Sammelaktionen (Entscheidung 536): Werte bestätigen und Sammelfreigabe der Bewertungen; der Server führt je Datensatz die Einzelaktion aus.
 * Abfragen planen und Meldeläufe starten (Issue #648) folgen demselben Muster und nennen die Gründe übersprungener Datensätze.
 * Darüber steht das Quartal eines Fonds je Unternehmen (`Quartalsfeld`).
 */

const SammelfreigabeDialog = lazy(() => import("../komponenten/SammelfreigabeDialog"));

const route = getRouteApi("/quarter");

type Stufe = "requests" | "values" | "valuations" | "reports" | "filings";
const STUFEN: readonly Stufe[] = ["requests", "values", "valuations", "reports", "filings"];

/** Erledigt und gesamt je Stufe aus den Zählern nach Status; `offen` ist die Zahl, auf die der Link der Summe filtert. */
function stand(stufen: QuartalStufen, stufe: Stufe): { erledigt: number; gesamt: number; offen: number } | null {
  const z = (k: keyof QuartalStufen) => stufen[k] as Record<string, number> | undefined;
  switch (stufe) {
    case "requests": {
      const a = z("requests");
      return a ? { erledigt: (a.submitted ?? 0) + (a.confirmed ?? 0), gesamt: (a.open ?? 0) + (a.submitted ?? 0) + (a.confirmed ?? 0), offen: a.open ?? 0 } : null;
    }
    case "values": {
      const a = z("requests");
      return a ? { erledigt: a.confirmed ?? 0, gesamt: (a.submitted ?? 0) + (a.confirmed ?? 0), offen: a.submitted ?? 0 } : null;
    }
    case "valuations": {
      const a = z("valuations");
      return a ? { erledigt: a.approved ?? 0, gesamt: (a.draft ?? 0) + (a.approved ?? 0), offen: a.draft ?? 0 } : null;
    }
    case "reports":
    case "filings": {
      const a = z(stufe);
      return a ? { erledigt: a.approved ?? 0, gesamt: (a.draft ?? 0) + (a.reviewed ?? 0) + (a.approved ?? 0), offen: (a.draft ?? 0) + (a.reviewed ?? 0) } : null;
    }
  }
}

/** Summenzeile der Tabelle „Je Fonds“ aus den Zählern über alle Fonds (dieselben Zahlen wie die Karten darüber). */
function summenzeile(stufen: QuartalStufen, label: string, keinWert: string): Record<string, ReactNode> {
  const zeile: Record<string, ReactNode> = { fonds: label };
  for (const stufe of STUFEN) {
    const s = stand(stufen, stufe);
    zeile[stufe] = s ? `${s.erledigt}/${s.gesamt}` : keinWert;
  }
  return zeile;
}

/** Link der Summe: Liste über alle Fonds mit Stichtag und dem Status, den die offene Zahl zählt. */
function SummenLink({ stufe, stichtag, children, label }: { stufe: Stufe; stichtag: string; children: ReactNode; label: string }) {
  switch (stufe) {
    case "requests":
      return <Link to="/metric-requests" search={{ stichtag, status: "offen" }} aria-label={label}>{children}</Link>;
    case "values":
      return <Link to="/metric-requests" search={{ stichtag, status: "eingereicht" }} aria-label={label}>{children}</Link>;
    case "valuations":
      return <Link to="/valuations" search={{ stichtag, status: "offen" }} aria-label={label}>{children}</Link>;
    case "reports":
      return <Link to="/reports" search={{ stichtag }} aria-label={label}>{children}</Link>;
    case "filings":
      return <Link to="/filings" search={{ stichtag }} aria-label={label}>{children}</Link>;
  }
}

/** Link einer Zelle: die Seite der Stufe im Fonds mit dem Stichtag als Filter (Issue #647), damit die Zahl der Zelle dort wiederzufinden ist. */
function FondsLink({ stufe, fundId, stichtag, children, label }: { stufe: Stufe; fundId: string; stichtag: string; children: ReactNode; label: string }) {
  switch (stufe) {
    case "requests":
    case "values":
      return <Link to="/funds/$fundId/metrics" params={{ fundId }} search={{ stichtag }} aria-label={label}>{children}</Link>;
    case "valuations":
      return <Link to="/funds/$fundId/valuation-round" params={{ fundId }} search={{ stichtag }} aria-label={label}>{children}</Link>;
    case "reports":
      return <Link to="/funds/$fundId/reports" params={{ fundId }} search={{ stichtag }} aria-label={label}>{children}</Link>;
    case "filings":
      return <Link to="/funds/$fundId/filings" params={{ fundId }} search={{ stichtag }} aria-label={label}>{children}</Link>;
  }
}

/** Ergebnis einer Sammelaktion: Zahlen und die Gründe übersprungener Datensätze mit Anzahl. */
function SammelErgebnis({ ergebnis }: { ergebnis: SammelAntwort }) {
  const alle = useT();
  const t = alle.arbeit.quartal;
  const gruende = new Map<string, number>();
  for (const r of ergebnis.results) if (r.result === "skipped" && r.code && r.code !== "four_eyes_violated") gruende.set(r.code, (gruende.get(r.code) ?? 0) + 1);
  return (
    <>
      <p className="app-arbeit__hinweis">
        {t.ergebnis(ergebnis.done, ergebnis.partial, ergebnis.skipped)}
        {ergebnis.results.some((r) => r.code === "four_eyes_violated") ? ` ${t.vierAugen}` : ""}
      </p>
      {gruende.size ? (
        <ul className="app-liste-klein app-arbeit__hinweis">
          {[...gruende].map(([code, anzahl]) => {
            const text = aufzaehlung(alle.fehler, code);
            return <li key={code}>{t.grund(anzahl, text === code ? alle.fehler.unbekannt : text)}</li>;
          })}
        </ul>
      ) : null}
    </>
  );
}

const plusTage = (datum: string, tage: number) => new Date(Date.parse(`${datum}T00:00:00Z`) + tage * 86_400_000).toISOString().slice(0, 10);

/**
 * Abfragen planen (Issue #648): eine Abfrage je aktiver Beteiligung ohne Abfrage zu diesem Quartal, Link per Mail an den hinterlegten Kontakt. Die einzige
 * Eingabe ist die Fälligkeit (Vorschlag: 30 Tage nach dem Quartalsende, frühestens in drei Tagen).
 */
function AbfragenPlanen({ stichtag }: { stichtag: string }) {
  const t = useT().arbeit.quartal;
  const sprache = useSprache();
  const planen = useAbfragenPlanen();
  const [offen, setOffen] = useState(false);
  const vorschlag = [plusTage(stichtag, 30), plusTage(new Date().toISOString().slice(0, 10), 3)].sort()[1]!;
  const [faellig, setFaellig] = useState(vorschlag);
  const [ergebnis, setErgebnis] = useState<SammelAntwort | null>(null);
  return (
    <div className="app-quartal__aktion">
      {offen ? (
        <form className="app-quartal__eingabe" onSubmit={(e) => {
          e.preventDefault();
          planen.mutate({ stichtag, faelligAm: faellig, sprache }, { onSuccess: (d) => { setErgebnis(d); setOffen(false); } });
        }}>
          <Feld label={t.faelligAm} type="date" value={faellig} onChange={(e) => setFaellig(e.target.value)} required hilfe={t.abfragenPlanenHilfe} />
          <div className="app-knoepfe">
            <Button type="submit" groesse="s" beschaeftigt={planen.isPending}>{planen.isPending ? t.laeuft : t.abfragenAnlegen}</Button>
            <Button variante="ruhig" groesse="s" onClick={() => setOffen(false)}>{t.abbrechen}</Button>
          </div>
        </form>
      ) : (
        <Button variante="sekundaer" groesse="s" onClick={() => { setOffen(true); setFaellig(vorschlag); }}>{t.abfragenPlanen}</Button>
      )}
      <div aria-live="polite">
        {planen.error ? <Hinweis variante="fehler">{t.fehlgeschlagen}</Hinweis> : null}
        {ergebnis ? <SammelErgebnis ergebnis={ergebnis} /> : null}
      </div>
    </div>
  );
}

/** Meldeläufe starten (Issue #648): je Fonds und aktivierter Definition, die zu diesem Quartalsende fällig ist, ein Lauf in der Sprache der Oberfläche. */
function MeldelaeufeStarten({ stichtag }: { stichtag: string }) {
  const t = useT().arbeit.quartal;
  const sprache = useSprache();
  const starten = useMeldelaeufeStarten();
  const [ergebnis, setErgebnis] = useState<SammelAntwort | null>(null);
  return (
    <div className="app-quartal__aktion">
      <Button variante="sekundaer" groesse="s" beschaeftigt={starten.isPending} onClick={() => starten.mutate({ stichtag, sprache }, { onSuccess: setErgebnis })}>
        {starten.isPending ? t.laeuft : t.meldelaeufeStarten}
      </Button>
      <div aria-live="polite">
        {starten.error ? <Hinweis variante="fehler">{t.fehlgeschlagen}</Hinweis> : null}
        {ergebnis ? <SammelErgebnis ergebnis={ergebnis} /> : null}
      </div>
    </div>
  );
}

/** Sammelaktion einer Stufe mit Ergebnis je Datensatz als Meldung (erledigt, teilweise, übersprungen). */
function SammelAktion({ stufe, stichtag, offen }: { stufe: Stufe; stichtag: string; offen: number }) {
  const t = useT().arbeit.quartal;
  const { darf } = useRechte();
  const freigabe = useSammelfreigabe();
  const bestaetigen = useWerteBestaetigen();
  const [ergebnis, setErgebnis] = useState<SammelAntwort | null>(null);
  const [liste, setListe] = useState(false);
  const aktion = stufe === "valuations" && darf("freigeber", null, "portfolio") ? freigabe : stufe === "values" && darf("bearbeiter", null, "kennzahlen") ? bestaetigen : null;
  if (!aktion || (offen === 0 && !ergebnis)) return null;
  const bewertungen = stufe === "valuations";
  const label = bewertungen ? t.sammelfreigabe : t.alleBestaetigen;
  return (
    <div className="app-quartal__aktion">
      {offen > 0 ? (
        <Button variante="sekundaer" groesse="s" beschaeftigt={aktion.isPending} aria-haspopup={bewertungen ? "dialog" : undefined}
          onClick={() => (bewertungen ? setListe(true) : bestaetigen.mutate(stichtag, { onSuccess: setErgebnis }))}>
          {aktion.isPending ? t.laeuft : label}
        </Button>
      ) : null}
      {liste ? <Suspense fallback={null}>
        <SammelfreigabeDialog stichtag={stichtag} laeuft={freigabe.isPending} onSchliessen={() => setListe(false)}
          onFreigeben={(valuations) => freigabe.mutate({ stichtag, valuations }, { onSuccess: (a) => { setErgebnis(a); setListe(false); }, onError: () => setListe(false) })} />
      </Suspense> : null}
      <div aria-live="polite">
        {aktion.error ? <Hinweis variante="fehler">{t.fehlgeschlagen}</Hinweis> : null}
        {ergebnis ? <SammelErgebnis ergebnis={ergebnis} /> : null}
      </div>
    </div>
  );
}

function StufenKarte({ stufe, stufen, stichtag }: { stufe: Stufe; stufen: QuartalStufen; stichtag: string }) {
  const t = useT().arbeit.quartal;
  const { darf } = useRechte();
  const s = stand(stufen, stufe);
  if (!s) return null;
  const name = t.stufen[stufe]!;
  return (
    <li className="app-karte app-quartal__stufe">
      <div className="app-quartal__kopf">
        <Fortschrittsring wert={s.erledigt} max={Math.max(s.gesamt, 1)} groesse={28} aria-label={t.erledigtVon(s.erledigt, s.gesamt)} />
        <h3 className="cw-t-untertitel app-quartal__name">{name}</h3>
      </div>
      <p className="app-quartal__zahl">
        <span className="app-zahl">{s.erledigt}</span> / <span className="app-zahl">{s.gesamt}</span> <span className="app-quartal__einheit">{t.erledigt}</span>
      </p>
      {s.offen > 0 ? (
        <SummenLink stufe={stufe} stichtag={stichtag} label={t.offenAnsehenFuer(s.offen, name)}>
          {t.offenAnsehen(s.offen)}
        </SummenLink>
      ) : s.gesamt > 0 ? (
        <span className="app-quartal__fertig">{t.alleErledigt}</span>
      ) : (
        // Leer: was fehlt, und wo es entsteht. Abfragen und Meldeläufe haben ihre Aktion darunter, die übrigen Stufen führen auf ihre Liste.
        <span className="app-quartal__fertig">
          {t.nichtsAngelegt}
          {stufe === "values" || stufe === "valuations" || stufe === "reports" ? (
            <>
              {" · "}
              <SummenLink stufe={stufe} stichtag={stichtag} label={t.listeOeffnenFuer(name)}>
                {t.listeOeffnen}
              </SummenLink>
            </>
          ) : null}
        </span>
      )}
      <SammelAktion stufe={stufe} stichtag={stichtag} offen={s.offen} />
      {stufe === "requests" && darf("bearbeiter", null, "kennzahlen") ? <AbfragenPlanen stichtag={stichtag} /> : null}
      {stufe === "filings" && darf("bearbeiter", null, "meldewesen") ? <MeldelaeufeStarten stichtag={stichtag} /> : null}
    </li>
  );
}

export function QuartalSeite() {
  const t = useT();
  const q = t.arbeit.quartal;
  const sprache = useSprache();
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const abfrage = useQuery(quartalStand(suche.stichtag ?? letztesQuartalsende()));
  const stichtag = abfrage.data?.asOf ?? suche.stichtag;
  const daten = abfrage.data;
  const spalten: TabelleSpalte<QuartalFonds>[] = [
    { schluessel: "fonds", kopf: q.fonds, zeilenkopf: true, zelle: (f) => f.shortName ?? f.fundName },
    {
      schluessel: "frist",
      kopf: q.frist,
      zelle: (f) => {
        // Fristen aus den Stammdaten des Fonds (Issue #683): die erste nicht erledigte; unbekannter Stand zählt als offen.
        if (!f.deadlines.length) return <span className="app-leer-text">{q.keineFrist}</span>;
        const naechste = f.deadlines.find((d) => d.done !== true);
        if (!naechste) return <span className="app-leer-text">{q.fristenErledigt}</span>;
        return (
          <span className="app-quartal__frist">
            {t.arbeit.heute.fristSchritt(naechste.step)} · <time dateTime={naechste.dueOn}>{formatDatum(naechste.dueOn, sprache)}</time>
            {" · "}
            {naechste.daysLeft < 0 ? <Status variante="fehlt">{t.arbeit.heute.fristTage(naechste.daysLeft)}</Status> : t.arbeit.heute.fristTage(naechste.daysLeft)}
          </span>
        );
      },
    },
    ...STUFEN.map((stufe): TabelleSpalte<QuartalFonds> => ({
      schluessel: stufe,
      kopf: q.stufen[stufe],
      zahl: true,
      zelle: (f) => {
        const s = stand(f.stages, stufe);
        if (!s || !stichtag) return <span aria-label={q.keinBereich}>{t.gemeinsam.keinWert}</span>;
        const wert = `${s.erledigt}/${s.gesamt}`;
        return (
          <FondsLink stufe={stufe} fundId={f.fundId} stichtag={stichtag} label={q.zelleFuer(wert, q.stufen[stufe]!, f.fundName)}>
            {wert}
          </FondsLink>
        );
      },
    })),
  ];
  return (
    <div className="app-seite">
      <Seitenkopf titel={q.titel} untertitel={q.untertitel} info={q.beschreibung}
        zeitbezug={
          <StichtagMenue
            fondsId={null}
            stichtag={stichtag ?? ""}
            mitLaufendem
            onStichtag={(neu) => void navigate({ search: (alt) => ({ ...alt, stichtag: neu ? quartalsendeBis(neu) : undefined }), replace: true })}
          />
        } />
      {abfrage.error ? <FehlerHinweis fehler={abfrage.error} /> : null}
      {abfrage.isPending ? <Skelettzeilen anzahl={5} /> : null}
      {daten && stichtag && daten.funds.length === 0 ? <Leer titel={q.leer} beschreibung={q.leerText} /> : null}
      {daten && stichtag && daten.funds.length > 0 ? (
        <>
          <Quartalsfeld fonds={daten.funds} stichtag={stichtag} />
          <section aria-labelledby="quartal-stufen">
            <h2 id="quartal-stufen" className="cw-t-untertitel">{q.summe}</h2>
            <ol className="app-quartal__stufen">
              {STUFEN.map((stufe) => (
                <StufenKarte key={stufe} stufe={stufe} stufen={daten.total} stichtag={stichtag} />
              ))}
            </ol>
          </section>
          <section aria-labelledby="quartal-fonds" className="app-karte app-quartal__fonds">
            <h2 id="quartal-fonds" className="cw-t-untertitel">{q.jeFonds}</h2>
            <Tabelle dicht beschriftung={q.tabelle} spalten={spalten} zeilen={daten.funds} zeilenSchluessel={(f) => f.fundId} leer={q.leer} fusszeile={summenzeile(daten.total, q.summeZeile, t.gemeinsam.keinWert)} />
            {daten.funds.some((f) => f.deadlines.length > 0) ? <p className="app-arbeit__hinweis">{q.fristHinweis}</p> : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
