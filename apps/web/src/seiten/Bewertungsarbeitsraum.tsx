import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Auswahl, Button, Feld, FilterChips, Kontrollfeld, Leer, Tabelle, formatBetrag, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { rundenListe, type RundeZeile } from "../api/abfragen";
import { fondsDefinitionen, meldeDateiUrl, useAktivierung, useLaufAnlegen } from "../api/meldewesen";
import { useRundeAnlegen } from "../api/mutationen";
import { Bereichskopf } from "../komponenten/Bereichskopf";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { NaechsterSchritt } from "../komponenten/Quartalsband";
import { useQuartalsschritte, Zeilenstand, type ArbeitsraumZeile } from "../komponenten/Quartalsschritte";
import { Skelettzeilen } from "../komponenten/Skelett";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { letztesQuartal, zeitraum } from "../lib/kennzahlen";
import { useRechte } from "../lib/rechte";
import { firmaZiel } from "../lib/firma";

const route = getRouteApi("/funds/$fundId/valuation-round");
const OffeneRunde = lazy(() => import("./Bewertungsrunde").then((m) => ({ default: m.OffeneRunde })));
const RundenpruefungHistorie = lazy(() => import("./Bewertungsrunde").then((m) => ({ default: m.RundenpruefungHistorie })));

type Zeile = ArbeitsraumZeile;
type Filter = "alle" | "meine" | "freigabe";

export function BewertungsarbeitsraumSeite() {
  const w = useT().runde.arbeitsraum;
  const { fundId } = route.useParams();
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const quartal = letztesQuartal();
  const datum = suche.stichtag ?? zeitraum("quartal", quartal.jahr, quartal.nummer).ende;
  return <div className="app-seite">
    <Bereichskopf titel={w.titel} info={w.info}>
    <div className="app-arbeitsraum-kopf">
      <Bewertungsexport key={datum} fondsId={fundId} datum={datum} />
      <Feld label={w.stichtag} type="date" value={datum}
        onChange={(e) => { if (e.target.value) void navigate({ search: (alt) => ({ ...alt, stichtag: e.target.value }), replace: true }); }} />
    </div>
    </Bereichskopf>
    <RundenHistorie fondsId={fundId} datum={datum} />
    <ArbeitsraumTabelle key={`${fundId}:${datum}:${suche.freigabe ?? false}`} fondsId={fundId} datum={datum} freigabe={suche.freigabe ?? false} />
  </div>;
}

function ArbeitsraumTabelle({ fondsId, datum, freigabe }: { fondsId: string; datum: string; freigabe: boolean }) {
  const t = useT();
  const w = t.runde.arbeitsraum;
  const sprache = useSprache();
  const ablauf = useQuartalsschritte(fondsId, datum);
  const { data, error, isPending, kontext, beiMir, eintraege, oeffnen } = ablauf;
  const { schreiben, kennzahlen, freigeber: istFreigeber } = kontext;
  const [filter, setFilter] = useState<Filter>(freigabe ? "freigabe" : "alle");
  const [auswahl, setAuswahl] = useState<string[]>([]);
  const [vorschlag, setVorschlag] = useState<"fortschreiben" | "letzte_runde">("fortschreiben");
  const [meldung, setMeldung] = useState("");
  const anlegen = useRundeAnlegen(fondsId);
  const kannFortschreiben = (z: Zeile) => schreiben && z.aktiv && !z.entwurf && !z.freigegeben && z.fortschreiben;
  const zeilen = (data?.zeilen ?? []).filter((z) => {
    if (filter === "alle") return true;
    if (beiMir(z)) return true;
    if (filter === "freigabe") return false;
    return (kennzahlen && z.abfrage?.status === "eingereicht") || (schreiben && z.aktiv &&
      (z.memoOffen || (!z.entwurf && !z.freigegeben)));
  });
  const erlaubteAuswahl = auswahl.filter((id) => zeilen.some((z) => z.beteiligungId === id && kannFortschreiben(z)));
  const spalten: TabelleSpalte<Zeile>[] = [
    // Die Auswahlspalte erscheint nur, wenn sich mindestens eine Zeile fortschreiben lässt (sonst bliebe die erste Spalte leer).
    ...(zeilen.some(kannFortschreiben) ? [{
      schluessel: "auswahl", kopf: <span className="cw-nur-lesen">{w.auswahl}</span>, className: "app-bewertungsraum-auswahl", zelle: (z: Zeile) => kannFortschreiben(z)
        ? <Kontrollfeld aria-label={w.auswahlFuer(z.organisation)} checked={auswahl.includes(z.beteiligungId)}
            onChange={(e) => setAuswahl((alt) => e.target.checked ? [...alt, z.beteiligungId] : alt.filter((id) => id !== z.beteiligungId))} />
        : null,
    }] : []),
    { schluessel: "unternehmen", kopf: t.runde.spalten.unternehmen, zeilenkopf: true, zelle: (z) =>
      <Link className="app-tabellenfirma" title={z.organisation} {...firmaZiel({ beteiligungId: z.beteiligungId, organisationId: z.organisationId, fondsId }, { stichtag: datum })}>{z.organisation}</Link> },
    { schluessel: "naechsterSchritt", kopf: w.naechsterSchritt, umbruch: "voll", className: "app-bewertungsraum-aktion",
      zelle: (z) => <NaechsterSchritt eintrag={eintraege(z)[0]} /> },
    { schluessel: "stand", kopf: w.stand, umbruch: "voll", zelle: (z) => <><Zeilenstand z={z} />
      {z.meldelaufId ? <div><Link to="/filings/$id" params={{ id: z.meldelaufId }}>{w.meldelaufOeffnen}</Link></div> : null}</> },
    { schluessel: "wert", kopf: t.runde.spalten.wert, zahl: true, zelle: (z) => {
      const wert = z.entwurf?.wert ?? z.freigegeben?.wert;
      return wert ? formatBetrag(wert, sprache, { waehrung: data?.waehrung ?? "EUR" }) : t.gemeinsam.keinWert;
    } },
    { schluessel: "hinweise", kopf: w.hinweise, umbruch: "voll", zelle: (z) => {
      const p = data?.pruefung?.positionen.find((p) => p.beteiligungId === z.beteiligungId);
      return <ul className="app-liste-klein">
        {z.ersteBewertung && !z.freigegeben ? <li>{w.ersteBewertung}</li> : null}
        {z.letzteRunde && z.referenzStichtag && z.letzteRunde > z.referenzStichtag ? <li>{t.bewertungen.richtlinie.neueRunde}</li> : null}
        {z.memoOffen ? <li>{p?.memo?.notiz ? t.bewertungen.pruefung.begruendungFehlt : t.bewertungen.pruefung.memoFehlt}</li> : null}
        {p?.grossePosition ? <li>{t.bewertungen.pruefung.grossePosition}</li> : null}
        {p?.hgb ? <li><Button variante="ruhig" onClick={() => oeffnen(z, "pruefung")}>{t.bewertungen.pruefung.hgb}</Button></li> : null}
      </ul>;
    } },

  ];
  return <section className="app-karte" aria-label={w.titel}>
    <div className="app-knoepfe">
      <FilterChips aria-label={w.filter} wert={filter} onWechsel={(id) => setFilter(id as Filter)} chips={[
        { id: "alle", label: w.alle },
        ...(schreiben || kennzahlen || istFreigeber ? [{ id: "meine", label: w.meine }] : []),
        ...(istFreigeber ? [{ id: "freigabe", label: w.freigabe }] : []),
      ]} />
      {erlaubteAuswahl.length ? <>
        <Auswahl label={t.runde.vorschlag} value={vorschlag} onChange={(e) => setVorschlag(e.target.value === "letzte_runde" ? "letzte_runde" : "fortschreiben")}>
          {(["fortschreiben", "letzte_runde"] as const).map((v) => <option key={v} value={v}>{aufzaehlung(t.runde.vorschlaege, v)}</option>)}
        </Auswahl>
        <Button beschaeftigt={anlegen.isPending} onClick={() => anlegen.mutate({ stichtag: datum, vorschlag, investmentIds: erlaubteAuswahl }, {
          onSuccess: (a) => { setAuswahl([]); setMeldung(t.runde.angelegt(a.bewertungen.length, a.uebersprungen.length)); },
        })}>{w.fortschreiben(erlaubteAuswahl.length)}</Button>
      </> : null}
    </div>
    {meldung ? <p role="status">{meldung}</p> : null}
    <FehlerHinweis fehler={error ?? anlegen.error ?? ablauf.aktion.error} />
    {isPending ? <Skelettzeilen anzahl={4} /> : null}
    {data && zeilen.length ? <Tabelle dicht className="app-bewertungsraum-tabelle" {...(zeilen.some((z) => eintraege(z).length > 1) ? { aktionen: (z: Zeile) => eintraege(z).slice(1) } : {})} beschriftung={w.tabelle} spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.beteiligungId} /> : null}
    {data && !zeilen.length ? <Leer kompakt titel={w.leer} beschreibung={filter === "alle" ? w.leerKeine : w.leerFilter} /> : null}
    {ablauf.dialogElement}
  </section>;
}

function RundenHistorie({ fondsId, datum }: { fondsId: string; datum: string }) {
  const t = useT();
  const sprache = useSprache();
  const { data } = useQuery(rundenListe(fondsId));
  const [offen, setOffen] = useState<RundeZeile | null>(null);
  const { darf } = useRechte();
  const historie = data?.daten ?? [];
  const laufend = historie.find((r) => r.status === "entwurf" && r.stichtag === datum);
  if (!historie.length) return null;
  return <>
    {laufend && darf("freigeber", fondsId, "portfolio") ? <div>
      <Button variante="sekundaer" onClick={() => setOffen(laufend)}>{t.runde.sammelfreigabe}</Button>
    </div> : null}
    <details className="app-karte">
      <summary>{t.runde.arbeitsraum.historie}</summary>
      <ul className="app-liste-klein">{historie.map((r) => <li key={r.id}>
        <Button variante="ruhig" onClick={() => setOffen(r)}>{formatDatum(r.stichtag, sprache)} · {aufzaehlung(t.runde.status, r.status)}</Button>
      </li>)}</ul>
    </details>
    {offen ? <Suspense fallback={<Skelettzeilen anzahl={3} />}>
      {offen.status === "entwurf" ? <OffeneRunde runde={offen} fondsId={fondsId} onSchliessen={() => setOffen(null)} />
        : <RundenpruefungHistorie runde={offen} onSchliessen={() => setOffen(null)} />}
    </Suspense> : null}
  </>;
}

function Bewertungsexport({ fondsId, datum }: { fondsId: string; datum: string }) {
  const w = useT().runde.arbeitsraum;
  const sprache = useSprache();
  const { darf } = useRechte();
  const sehen = darf("betrachter", fondsId, "meldewesen");
  const schreiben = darf("bearbeiter", fondsId, "meldewesen");
  const verwalten = darf("verwalter", fondsId, "meldewesen");
  const definitionen = useQuery({ ...fondsDefinitionen(fondsId), enabled: sehen });
  const aktivierung = useAktivierung(fondsId);
  const anlegen = useLaufAnlegen();
  const [lauf, setLauf] = useState<{ id: string; entwurf: boolean } | null>(null);
  const standard = definitionen.data?.find((d) => d.schluessel === "bewertungstabelle");
  if (!standard || (!standard.aktiviert && !verwalten)) return null;
  return <div>
    {standard.aktiviert && schreiben ? <Button variante="sekundaer" beschaeftigt={anlegen.isPending} onClick={() => anlegen.mutate({
      fondsId, definition: standard.schluessel, stichtag: datum, sprache, reuseUnchanged: true,
    }, { onSuccess: (a) => {
      setLauf({ id: a.id, entwurf: !a.interneDateiFertig });
      const link = document.createElement("a");
      link.href = meldeDateiUrl(a.id, "meldung");
      link.download = "";
      link.click();
    } })}>{w.excel}</Button> : null}
    {!standard.aktiviert && verwalten ? <Button variante="sekundaer" beschaeftigt={aktivierung.isPending}
      onClick={() => aktivierung.mutate({ schluessel: standard.schluessel, aktiv: true })}>{w.tabelleAktivieren}</Button> : null}
    {lauf ? <p role="status">{lauf.entwurf ? w.excelEntwurf : w.excelFertig}{" "}
      <Link to="/filings/$id" params={{ id: lauf.id }}>{w.meldelaufOeffnen}</Link></p> : null}
    <FehlerHinweis fehler={anlegen.error ?? aktivierung.error} />
  </div>;
}
