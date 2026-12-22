import { StichtagMenue } from "../StichtagMenue";
import { BelegPanel, useBelegMoeglich } from "../BelegKnopf";
import { lazy, Suspense, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowsClockwiseIcon, Auswahl, ChartLineUpIcon, ChartPieSliceIcon, CoinsIcon, PercentIcon, UsersIcon, Fakten, FileTextIcon, Hinweis, HouseIcon, Karte, Kennzahl, KennzahlenReihe, ListIcon, ScalesIcon, Seitenpanel, StackIcon, Status, TabLaedt, formatBetrag, formatDatum, formatMultiple, formatProzent, type StatusVariante, type TabelleSpalte, type MenueEintrag } from "@carraway/ui";
import { beteiligungDetail, finanzierungsrunden, fondsUebersicht, type BeteiligungDetail } from "../../api/abfragen";
import { BewertungenAbschnitt } from "../BewertungenAbschnitt";
import { DokumenteAbschnitt } from "../DokumenteAbschnitt";
import { RegisterHinweise } from "../Register";
import { Fundstellen, fundstellenLinks } from "../Fundstellen";
import { Bewertungsverlauf } from "../Bewertungsverlauf";
import { HerkunftDialog } from "../HerkunftDialog";
import { ExitSzenario } from "../ExitSzenario";
import { InstrumentAbschnitt, InstrumentAktionen } from "../InstrumentAbschnitt";
import { KapitalAbschnitt } from "../KapitalAbschnitt";
import { Anteilsbalken } from "../Anteilsbalken";
import { KennzahlenTab } from "../KennzahlenTab";
import { RundenAbschnitt } from "../Runden";
import { SchluesselAbschnitt } from "../SchluesselAbschnitt";
import { TransaktionenAbschnitt } from "../TransaktionenAbschnitt";
import { filterWert, formatBetragMitCent, gruppeWert, type TxFilter, type TxGruppe } from "../../lib/transaktionen";
import { NurLesen } from "../NurLesen";
import { Quartalsband } from "../Quartalsband";
import { letztesQuartalsende, quartalsendeBis } from "../../lib/kennzahlen";
import { useQuartalsschritte } from "../Quartalsschritte";
import type { BogenEntwurf, BogenSpeicher } from "../Bewertungsrichtlinie";
import { Zusatzfelder } from "../Zusatzfelder";
import type { AktenOrt, AktenSicht } from "./orte";
import { WaehrungsAbschnitt } from "../WaehrungsAbschnitt";
import { Waehrungsleiste } from "../Waehrungsleiste";
import { beteiligungWaehrungssicht, kursWaehrungen } from "../../api/waehrung";
import { betragDerSicht, sichtAusSuche, type WaehrungSuche } from "../../lib/waehrung";
import { aufzaehlung, useSprache, useT } from "../../i18n";
import { useSichtbar } from "../../lib/bereiche";
import { alle as alleErweiterungen } from "../../erweiterung";
import { useBereich, useRechte } from "../../lib/rechte";
import { quartalsberichtUrl } from "../../lib/berichteUrl";
import { formatWissensstand } from "../../lib/wissensstand";
import { firmaZiel } from "../../lib/firma";

/**
 * Abschnitte einer Position (Beteiligung eines Fonds an einer Firma) für die Akte: Lage, Wert, Kennzahlen, Kapital, Zahlungen, Ablage und
 * Stammdaten mit ihren Sichten, dazu Kopfteile (Status, Stichtag, Aktionen), Hinweise über der Leiste und die Dialoge. Die Seite, die die Position
 * zeigt (Akte der Beteiligung, Unternehmensakte), ordnet die Abschnitte in ihr Inhaltsverzeichnis und bestimmt Adresse und Rückweg.
 */

// Die Bereiche Instrumente und Zinsen laden erst, wenn jemand sie öffnet.
// Der Dialog lädt erst, wenn jemand ihn öffnet (gemeinsam mit dem Vorgangsdialog der Instrumente in einem eigenen Abschnitt).
const StornoDialog = lazy(() => import("../VorgangDialoge").then((m) => ({ default: m.StornoDialog })));
const InstrumenteAbschnitt = lazy(() => import("../InstrumenteAbschnitt").then((m) => ({ default: m.InstrumenteAbschnitt })));
const ZinsenAbschnitt = lazy(() => import("../ZinsenAbschnitt").then((m) => ({ default: m.ZinsenAbschnitt })));
const RichtlinienBogen = lazy(() => import("../Bewertungsrichtlinie").then((m) => ({ default: m.RichtlinienBogen })));
const MandateAbschnitt = lazy(() => import("../MandateAbschnitt").then((m) => ({ default: m.MandateAbschnitt })));

type Vorgang = BeteiligungDetail["vorgaenge"][number];
type KennzahlName = keyof BeteiligungDetail["kennzahlen"];

export const STATUS_VARIANTE: Record<string, StatusVariante> = { aktiv: "freigegeben", exit: "entwurf", insolvent: "fehlt", abgeschrieben: "fehlt" };
const DEAL_STATUS: Record<string, StatusVariante> = { offen: "pruefung", investiert: "freigegeben", abgesagt: "fehlt" };
const REIHENFOLGE: KennzahlName[] = ["investiert", "rueckfluesse", "bewertung", "multiple", "irr"];
/** Wohin eine Kennzahl beim Anklicken springt (Ort und Reiter); Multiple und IRR haben keine eigene Stelle. */
const KENNZAHL_ZIEL: Partial<Record<KennzahlName, [string, string]>> = { investiert: ["zahlungen", "transaktionen"], rueckfluesse: ["zahlungen", "transaktionen"], bewertung: ["bewertung", "bewertungen"] };
/** Investiert und Rückflüsse öffnen die Transaktionen schon gefiltert auf ihre Buchungen. */
const KENNZAHL_FILTER: Partial<Record<KennzahlName, TxFilter>> = { investiert: "auszahlungen", rueckfluesse: "rueckfluesse" };

/** Abschnitt der Akte für eine Sicht einer Erweiterung (`gruppe`); unbekannte Gruppen stehen in der Lage. */
const ERWEITERUNG_ORT: Record<string, string> = { lage: "uebersicht", wert: "bewertung", bewertung: "bewertung", kennzahlen: "kennzahlen", unternehmen: "kennzahlen", ablage: "ablage", kapital: "kapitaltabelle", zahlungen: "zahlungen" };

/** Suche der Akte einer Position (Adresse der Seite, die sie zeigt). */
export type PositionsSuche = { stichtag?: string; stand?: string; bewertungId?: string; rundeId?: string; art?: string; gruppierung?: string; tab?: string; unter?: string } & WaehrungSuche;

/** Ändert die Suche der Seite (Ort, Filter, Stichtag); die Adresse selbst bestimmt die Seite. */
export type SucheAendern = (o: { search: (alt: Record<string, unknown>) => Record<string, unknown>; replace?: boolean; resetScroll?: boolean }) => void;

export interface Positionsakte {
  d: BeteiligungDetail;
  /** Orte der Position in Lesereihenfolge, nur mit erlaubten Sichten und ohne leere Orte. */
  orte: AktenOrt[];
  /** Status der Beteiligung für den Seitenkopf. */
  status: ReactNode;
  /** Stichtag, Wissensstand und Währungssicht für den Seitenkopf. */
  zeitbezug: ReactNode;
  /** Aktionen der Position (Vorgang erfassen, Quartalsbericht). */
  aktionen: ReactNode;
  /** Dieselben Aktionen mit weiteren Einträgen im Menü (Aktionen der Firma), damit der Kopf nur ein Menü „Weitere Aktionen“ hat. */
  aktionenMit: (weitere: MenueEintrag[]) => ReactNode;
  /** Hinweise und Kennzahlen zwischen Kopf und Inhaltsverzeichnis. */
  /** Über dem Abschnitt: Hinweise überall, Kennzahlen und Quartalsband nur im Abschnitt Lage. */
  oben: (ortId: string, zeitlinie?: ReactNode) => ReactNode;
  /** Dialoge und Seitenpanels der Position. */
  dialoge: ReactNode;
  /** Beteiligungen desselben Fonds, nach Namen sortiert (für den Umschalter). */
  geschwister: { id: string; organisation: { id: string; name: string } }[];
  /** Lesen beim Wissensstand eines früheren Zeitpunkts. */
  lesend: boolean;
}

/**
 * Baut die Abschnitte einer Position. `springe` öffnet einen Ort der Seite (aus Kennzahlen und Quartalsband); `aendern` schreibt die Suche der Seite.
 * Lädt die Beteiligung mit Suspense; nur für Personen mit dem Bereich Portfolio am Fonds der Position aufrufen.
 */
export function usePositionsakte({ id, suche, aendern, springe }: { id: string; suche: PositionsSuche; aendern: SucheAendern; springe: (ort: string, sicht: string, filter?: TxFilter) => void }): Positionsakte {
  const t = useT();
  const sprache = useSprache();
  const { stichtag, stand } = suche;
  const { data: d } = useSuspenseQuery(beteiligungDetail(id, stichtag, stand));
  // Kapitaltabelle und Wasserfall gibt es nur, wo der Fonds Anteile aus Finanzierungsrunden hält (nicht bei Darlehen).
  // Zinsen gibt es nur mit einem darlehensartigen Instrument.
  const haltZinsen = d.instrumente.some((i) => i.darlehensartig);
  const haltAnteile = d.runden.some((r) => r.positionen.some((p) => p.diesesFonds));
  // Währungssicht (Etappe 21): Lokal | Fonds | Vergleich, in der Adresse; Fonds ist die Sicht der Kennzahlen.
  const sicht = sichtAusSuche(suche);
  const { data: ws } = useQuery(beteiligungWaehrungssicht(id, { stichtag, stand, vergleich: suche.vergleich }));
  const { data: kursWaehrungenListe } = useQuery(kursWaehrungen());
  const zeigeLeiste = Boolean(ws && (ws.waehrungen.lokal !== ws.waehrungen.fonds || (kursWaehrungenListe?.length ?? 0) > 1 || suche.sicht));
  const aendereSicht = (neu: WaehrungSuche) => aendern({ search: (alt) => ({ ...alt, sicht: neu.sicht, vergleich: neu.vergleich }), replace: true });
  const [herkunft, setHerkunft] = useState<KennzahlName | null>(null);
  const [markiert, setMarkiert] = useState<string | null>(null);
  const { darf } = useRechte();
  const mitBerichten = useBereich("berichte");
  const mitDealflow = useBereich("dealflow");
  const schreiben = darf("bearbeiter", d.fonds.id, "portfolio");
  const [storno, setStorno] = useState<Vorgang | null>(null);
  const [belegFuer, setBelegFuer] = useState<Vorgang | null>(null);
  // Filter der Transaktionen nach Instrument ("" = alle); er gilt nur, solange die Beteiligung mehrere Instrumente hat.
  const [instrumentFilter, setInstrumentFilter] = useState("");
  // Eigene Felder einer Runde oder eines Vorgangs im Seitenpanel (Etappe 21).
  const [felderPanel, setFelderPanel] = useState<{ objekt: "runde" | "vorgang"; id: string; titel: string } | null>(null);
  // Quartalsablauf zum Quartalsende des Stichtags (nicht beim Wissensstand eines früheren Zeitpunkts): Band oben und Bogen im Abschnitt Wert.
  const quartalsende = stichtag ? quartalsendeBis(stichtag) : letztesQuartalsende();
  const ablauf = useQuartalsschritte(d.fonds.id, quartalsende, { aktiv: !stand });
  // Eingaben im Bogen der Akte je Beteiligung und Quartalsende; sie bleiben beim Wechsel des Abschnitts erhalten (im Speicher der Seite).
  const bogenEntwuerfe = useRef(new Map<string, BogenEntwurf>());
  const bogenSchluessel = `${id}:${quartalsende}`;
  const bogenSpeicher = useMemo<BogenSpeicher>(() => ({
    lesen: () => bogenEntwuerfe.current.get(bogenSchluessel),
    schreiben: (e) => { if (e) bogenEntwuerfe.current.set(bogenSchluessel, e); else bogenEntwuerfe.current.delete(bogenSchluessel); },
  }), [bogenSchluessel]);
  const [bogenZu, setBogenZu] = useState(false);
  const keinWert = t.gemeinsam.keinWert;
  const b = t.beteiligung;

  const k = d.kennzahlen;
  const werte = {
    multiple: k.multiple.wert === null ? keinWert : formatMultiple(k.multiple.wert, sprache),
    // Die API liefert den IRR als Bruch ("0.12"), die Anzeige in Prozent.
    irr: k.irr.wert === null ? keinWert : formatProzent(Number(k.irr.wert) * 100, sprache),
  };
  const offen = herkunft ? k[herkunft] : null;
  const betragName = (name: KennzahlName): name is "investiert" | "rueckfluesse" | "bewertung" => name === "investiert" || name === "rueckfluesse" || name === "bewertung";
  // Die gewählte Währung gilt für die Kachel und den exakten Betrag im Rechenweg.
  const kennzahlBetrag = (name: "investiert" | "rueckfluesse" | "bewertung") => {
    const betraege = ws?.kennzahlen[name];
    return ws && betraege && sicht !== "fonds"
      ? betragDerSicht(betraege, sicht, ws.waehrungen)
      : { wert: k[name].wert ?? "0", waehrung: d.fonds.waehrung };
  };
  const exakterBetrag = herkunft && betragName(herkunft) ? kennzahlBetrag(herkunft) : null;
  const kennzahlWert = (name: KennzahlName) => {
    if (!betragName(name)) return werte[name];
    const x = kennzahlBetrag(name);
    return x.wert === null ? t.waehrung.luecke : formatBetrag(x.wert, sprache, { kompakt: true, waehrung: x.waehrung });
  };
  const titelInSicht = (name: KennzahlName) => (ws && sicht !== "fonds" && betragName(name) ? t.waehrung.kennzahlIn(b[name], betragDerSicht({ fonds: "0", lokal: "0", vergleich: "0" }, sicht, ws.waehrungen).waehrung) : b[name]);
  const sichtWaehrung = ws ? betragDerSicht({ fonds: "0", lokal: "0", vergleich: "0" }, sicht, ws.waehrungen).waehrung : null;
  const sichtKurse = ws && sichtWaehrung ? ws.bewertungKurse.filter((x) => x.nach === sichtWaehrung) : [];
  const sichtLuecken = ws && sicht === "haus" ? ws.hausLuecken : ws && sichtWaehrung ? ws.luecken.filter((x) => x.nach === sichtWaehrung) : [];
  const sichtVorgaenge = new Map((ws?.vorgaenge ?? []).map((v) => [v.id, v]));


  const vorgangNachId = new Map(d.vorgaenge.map((v) => [v.id, v]));
  function springeZu(e: MouseEvent, ziel: Vorgang) {
    e.preventDefault();
    setMarkiert(ziel.id);
    const element = document.getElementById(`vorgang-${ziel.id}`);
    element?.scrollIntoView?.({ block: "center" });
    element?.focus({ preventScroll: true });
  }
  const verweis = (ziel: Vorgang) => (
    <a href={`#vorgang-${ziel.id}`} aria-label={b.vorgaenge.springeZu(formatDatum(ziel.valuta, sprache), aufzaehlung(t.vorgangArt, ziel.art))} onClick={(e) => springeZu(e, ziel)}>
      {formatDatum(ziel.valuta, sprache)}
    </a>
  );

  const mehrereInstrumente = d.instrumente.length > 1;
  const trancheNummer = new Map(d.instrumente.flatMap((i) => i.tranchen).map((x) => [x.id, x.nummer === null ? undefined : String(x.nummer)]));
  const vs = b.vorgaenge.spalten;
  const vorgaenge: TabelleSpalte<Vorgang>[] = [
    {
      schluessel: "valuta",
      kopf: vs.valuta,
      zelle: (v) => (
        <span id={`vorgang-${v.id}`} tabIndex={-1} className="app-zahl">
          {formatDatum(v.valuta, sprache)}
        </span>
      ),
    },
    {
      // Art mit Zusammenhang (Storno, storniert) darunter; eine Spalte weniger, damit die Tabelle bei 1280 px passt.
      schluessel: "art",
      kopf: vs.art,
      umbruch: "voll",
      zelle: (v) => {
        const zusammenhang = (() => {
          const partner = vorgangNachId.get(v.istStorno ? (v.storniertVorgangId ?? "") : (v.stornoVorgangId ?? ""));
          if (!v.istStorno && !v.storniert) return keinWert;
          return (
            <span className="app-zusammenhang">
              <Status variante={v.istStorno ? "pruefung" : "fehlt"}>{v.istStorno ? b.vorgaenge.storno : b.vorgaenge.storniert}</Status>
              {partner ? (
                <span>
                  {v.istStorno ? b.vorgaenge.stornoZu : b.vorgaenge.storniertDurch}: {verweis(partner)}
                </span>
              ) : null}
            </span>
          );
        })();
        return (
          <>
            {aufzaehlung(t.vorgangArt, v.art)}
            {v.art === "zins" && v.kapitalisiert ? <> ({b.vorgaenge.kapitalisiert})</> : null}
            {v.art === "wertberichtigung" ? <> <span className="app-leer-text">{b.vorgaenge.bilanziell}</span></> : null}
            {v.ohneGeldfluss ? <> <Status title={b.vorgaenge.ohneGeldflussHilfe}>{b.vorgaenge.ohneGeldfluss}</Status></> : null}
            {zusammenhang === keinWert ? null : <div className="app-tx-zusammenhang">{zusammenhang}</div>}
          </>
        );
      },
    },
    { schluessel: "instrument", kopf: vs.instrument, umbruch: "vorschau", zelle: (v) => v.instrumentBezeichnung ?? keinWert },
    { schluessel: "tranche", kopf: vs.tranche, zahl: true, zelle: (v) => (v.trancheId ? (trancheNummer.get(v.trancheId) ?? keinWert) : keinWert) },
    {
      schluessel: "betrag",
      kopf: sichtWaehrung && sicht !== "fonds" ? t.waehrung.kennzahlIn(vs.betrag, sichtWaehrung) : vs.betrag,
      zahl: true,
      zelle: (v) => {
        const sv = sicht !== "fonds" && ws ? sichtVorgaenge.get(v.id) : undefined;
        const x = sv && ws ? betragDerSicht(sv.betrag, sicht, ws.waehrungen) : null;
        const text = x ? (x.wert === null ? <span className="app-luecke" title={t.waehrung.lueckeTitel}>{t.waehrung.luecke}</span> : formatBetragMitCent(x.wert, sprache, x.waehrung)) : formatBetragMitCent(v.betrag, sprache);
        return v.storniert ? <s>{text}</s> : text;
      },
    },
    { schluessel: "bemerkung", kopf: vs.bemerkung, umbruch: "vorschau", zelle: (v) => v.bemerkung ?? keinWert },
  ];
  // Aktionen je Vorgang im Menü „⋯“: eigene Felder, Stornieren, Beleg erzeugen.
  const belegMoeglich = useBelegMoeglich(d.fonds.id);
  const belegArt = (v: Vorgang): "auszahlung" | "zinsbuchung" | "frei" => (v.art === "auszahlung" ? "auszahlung" : v.art === "zins" ? "zinsbuchung" : "frei");
  const vorgangAktionen = (v: Vorgang): MenueEintrag[] => {
    const name = t.zusatzfelder.vorgangFelderZeile(formatDatum(v.valuta, sprache), aufzaehlung(t.vorgangArt, v.art));
    const offen = !(stand || !schreiben) && !v.istStorno && !v.storniert;
    return [
      { id: "felder", label: t.zusatzfelder.feldKnopf, onClick: () => setFelderPanel({ objekt: "vorgang", id: v.id, titel: name }) },
      ...(offen ? [{ id: "storno", label: t.stornoForm.zeile(aufzaehlung(t.vorgangArt, v.art), formatDatum(v.valuta, sprache)), onClick: () => setStorno(v) }] : []),
      ...(offen && belegMoeglich(belegArt(v)) ? [{ id: "beleg", label: t.buchhaltung.erzeugen.knopf, onClick: () => setBelegFuer(v) }] : []),
    ];
  };

  const lesend = Boolean(stand);
  const uebersicht = () => (
    <>
      <InstrumentAbschnitt beteiligungId={d.beteiligung.id} schreibgeschuetzt={lesend || !schreiben} wegenStand={lesend}>
        <Karte titel={b.deal.titel}>
          <Fakten
            darstellung="liste"
            eintraege={[
            ...(d.deal
              ? [
                  {
                    label: b.deal.titel,
                    wert: (
                      mitDealflow ? (
                        <Link to="/deals/$id" params={{ id: d.deal.id }}>
                          {b.deal.zumDeal}: {d.deal.titel}
                        </Link>
                      ) : d.deal.titel
                    ),
                  },
                  { label: t.deal.phase, wert: aufzaehlung(t.dealPhase, d.deal.phase) },
                  { label: t.dealflow.spalten.status, wert: <Status variante={DEAL_STATUS[d.deal.status] ?? "entwurf"}>{aufzaehlung(t.dealStatus, d.deal.status)}</Status> },
                ]
              : [{ label: b.deal.titel, wert: b.deal.keiner }]),
            {
              label: b.organisation,
              wert: (
                <Link {...firmaZiel({ organisationId: d.organisation.id, art: d.organisation.art })}>
                  {d.organisation.name}
                </Link>
              ),
            },
          ]}
          />
        </Karte>
        <Fundstellen fundstellen={d.fundstellen} />
      </InstrumentAbschnitt>
    </>
  );

  const gefiltert = mehrereInstrumente && instrumentFilter ? d.vorgaenge.filter((v) => v.instrumentId === instrumentFilter) : d.vorgaenge;
  const filter = filterWert(suche.art);
  const gruppe = gruppeWert(suche.gruppierung);
  // Filter und Gruppierung stehen in der Adresse (`art`, `gruppierung`); der Standard (Alle, nicht gruppiert) bleibt aus ihr heraus.
  const setzeAnsicht = (neu: { filter?: TxFilter; gruppe?: TxGruppe }) =>
    aendern({ search: (alt) => ({ ...alt, ...("filter" in neu ? { art: neu.filter === "alle" ? undefined : neu.filter } : {}), ...("gruppe" in neu ? { gruppierung: neu.gruppe === "keine" ? undefined : neu.gruppe } : {}) }), replace: true });
  const transaktionen = () => (
    <Abschnitt
      id="vorgaenge"
      titel={b.vorgaenge.titel}
      aktionen={
        mehrereInstrumente ? (
          <Auswahl label={b.vorgaenge.filter} kompakt labelVersteckt value={instrumentFilter} onChange={(e) => setInstrumentFilter(e.target.value)}>
            <option value="">{b.vorgaenge.filterAlle}</option>
            {d.instrumente.map((i) => (
              <option key={i.id} value={i.id}>
                {i.bezeichnung}
              </option>
            ))}
          </Auswahl>
        ) : null
      }
    >
      <TransaktionenAbschnitt
        zeilen={gefiltert}
        spalten={vorgaenge}
        zeilenSchluessel={(v) => v.id}
        ausgewaehlt={(v) => v.id === markiert}
        filter={filter}
        gruppe={gruppe}
        onFilter={(f) => setzeAnsicht({ filter: f })}
        onGruppe={(g) => setzeAnsicht({ gruppe: g })}
        mitSummen={sicht === "fonds"}
        aktionen={vorgangAktionen}
      />
    </Abschnitt>
  );

  const rundenListe = useQuery(finanzierungsrunden(d.organisation.id));
  const rundenAnzahl = rundenListe.data?.length;

  // Gliederung als Akte: Abschnitte in der Seitenleiste in der Reihenfolge des Lesens (Lage, Wert, Kennzahlen, Kapital, Zahlungen, Ablage,
  // Stammdaten), jeder mit Stand und Zähler. Gleichrangige Sichten eines Abschnitts sind Reiter (eigene Adresse über `unter`); am Ende führt
  // „Weiter in der Akte“ zum nächsten Abschnitt. Sichten anderer Bereiche fallen ohne Recht weg (`lib/bereiche.ts`), ihre Kennungen bleiben.
  const zusatz = alleErweiterungen("beteiligungReiter").filter((r) => !r.bereich || darf("betrachter", d.fonds.id, r.bereich));
  const reiterZusatz = (ort: string): AktenSicht[] =>
    zusatz.filter((r) => (ERWEITERUNG_ORT[r.gruppe] ?? "uebersicht") === ort).map((r) => ({ id: r.unter ?? r.id, recht: r.id, label: r.label(t), ...(r.icon ? { icon: r.icon } : {}), inhalt: () => r.inhalt({ beteiligungId: d.beteiligung.id, organisationId: d.organisation.id, fondsId: d.fonds.id, name: d.organisation.name, lesend }) }));
  const quartalsZeile = ablauf.data?.zeilen.find((z) => z.beteiligungId === d.beteiligung.id);
  const naechster = quartalsZeile ? ablauf.naechster(quartalsZeile) : null;
  // Der Bogen steht im Abschnitt Wert, solange die Bewertung zum Quartalsende offen ist (nicht beim Wissensstand eines früheren Zeitpunkts).
  const bogenOffen = !lesend && !bogenZu && naechster?.schritt === "bewerten";
  const lage: AktenSicht[] = [{ id: "uebersicht", label: t.tabs.lage, inhalt: uebersicht }, ...reiterZusatz("uebersicht")];
  const bewertung: AktenSicht[] = [
    {
      id: "bewertungen",
      icon: ScalesIcon,
      label: t.tabs.bewertungen,
      inhalt: () => (
        <>
          {/* Die Liste der Bewertungen mit ihren Aktionen steht vor dem langen Bogen: sie wird häufiger gebraucht. */}
          <BewertungenAbschnitt organisationId={d.organisation.id} organisation={d.organisation.name} waehrung={d.fonds.waehrung} bewertungId={suche.bewertungId} stand={stand} beteiligungId={d.beteiligung.id} fondsId={d.fonds.id} stichtag={d.stichtag} lesend={lesend} />
          {bogenOffen ? (
            <Suspense fallback={<TabLaedt />}>
              <RichtlinienBogen inline id={d.beteiligung.id} organisationId={d.organisation.id} organisation={d.organisation.name} fondsId={d.fonds.id} stichtag={quartalsende}
                waehrung={d.fonds.waehrung} speicher={bogenSpeicher} schliessen={() => setBogenZu(true)} />
            </Suspense>
          ) : null}
        </>
      ),
    },
    { id: "verlauf", icon: ChartLineUpIcon, label: t.tabs.bewertungsverlauf, inhalt: () => <Bewertungsverlauf d={d} /> },
    ...reiterZusatz("bewertung"),
    { id: "waehrung", icon: ArrowsClockwiseIcon, label: t.tabs.waehrung, inhalt: () => <WaehrungsAbschnitt beteiligungId={d.beteiligung.id} fondsId={d.fonds.id} stichtag={d.stichtag} stand={stand} vergleich={suche.vergleich} lesend={lesend} /> },
  ];
  const kennzahlen: AktenSicht[] = [
    { id: "werte", icon: ChartLineUpIcon, label: t.tabs.kennzahlen, inhalt: () => <KennzahlenTab beteiligungId={d.beteiligung.id} fondsId={d.fonds.id} lesend={lesend} /> },
    ...reiterZusatz("kennzahlen"),
  ];
  const kapital: AktenSicht[] = [
    { id: "runden", icon: CoinsIcon, label: t.tabs.finanzierungsrunden, zaehler: rundenAnzahl || undefined, inhalt: () => <><Anteilsbalken runden={d.runden} /><RundenAbschnitt organisationId={d.organisation.id} fondsId={d.fonds.id} lesend={lesend} rundeId={suche.rundeId} onRunde={(id) => aendern({ search: (alt) => ({ ...alt, rundeId: id }) })} onFelder={(r) => setFelderPanel({ objekt: "runde", id: r.id, titel: t.zusatzfelder.felderVon(r.bezeichnung) })} /></> },
    // Kapitaltabelle und Exit-Szenario gibt es nur, wo der Fonds Anteile aus Finanzierungsrunden hält (nicht bei Darlehen).
    ...(haltAnteile
      ? [
          { id: "anteile", icon: ChartPieSliceIcon, label: t.tabs.anteile, inhalt: () => <KapitalAbschnitt beteiligungId={d.beteiligung.id} organisationId={d.organisation.id} fondsId={d.fonds.id} stichtag={d.stichtag} lesend={lesend} /> },
          { id: "wasserfall", icon: StackIcon, label: t.tabs.exitSzenario, inhalt: () => <ExitSzenario beteiligungId={d.beteiligung.id} postMoney={d.runden.at(-1)?.postMoney ?? null} /> },
        ]
      : []),
    ...reiterZusatz("kapitaltabelle"),
  ];
  const zahlungen: AktenSicht[] = [
    {
      id: "instrumente",
      icon: FileTextIcon,
      label: t.tabs.instrumente,
      zaehler: d.instrumente.length > 1 ? d.instrumente.length : undefined,
      inhalt: () => (
        <InstrumenteAbschnitt
          beteiligungId={d.beteiligung.id}
          organisationId={d.organisation.id}
          fondsId={d.fonds.id}
          runden={d.runden.map((r) => ({ id: r.id, bezeichnung: r.bezeichnung, datum: r.datum, belegt: r.positionen.some((p) => p.diesesFonds) }))}
          schreibgeschuetzt={lesend || !schreiben}
          wegenStand={lesend}
        />
      ),
    },
    { id: "transaktionen", icon: ArrowsClockwiseIcon, label: t.tabs.transaktionen, inhalt: transaktionen },
    ...(haltZinsen ? [{ id: "zinsen", icon: PercentIcon, label: t.tabs.zinsenInstrument, inhalt: () => <ZinsenAbschnitt beteiligungId={d.beteiligung.id} fondsId={d.fonds.id} stichtag={d.stichtag} stand={stand} schreiben={!lesend && schreiben} /> }] : []),
    ...reiterZusatz("zahlungen"),
  ];
  const ablage: AktenSicht[] = [
    { id: "dokumente", icon: FileTextIcon, label: t.tabs.dokumente, inhalt: () => <DokumenteAbschnitt zielTyp="beteiligung" zielId={d.beteiligung.id} fondsId={d.fonds.id} lesend={Boolean(stand)} /> },
    { id: "gremien", icon: UsersIcon, label: t.tabs.gremien, inhalt: () => <MandateAbschnitt beteiligungId={d.beteiligung.id} schreiben={!lesend && schreiben} /> },
    ...reiterZusatz("ablage"),
  ];
  const stammdaten: AktenSicht[] = [
    { id: "foerderung", label: t.tabs.foerderung, inhalt: () => <SchluesselAbschnitt beteiligungId={d.beteiligung.id} fondsId={d.fonds.id} lesend={lesend} /> },
    ...(["beteiligung", "instrument"] as const).map((o) => ({
      id: `felder-${o}`,
      label: o === "beteiligung" ? t.tabs.felderBeteiligung : t.tabs.felderInstrument,
      inhalt: () => <Zusatzfelder key={o} objekt={o} id={d.beteiligung.id} fondsId={d.fonds.id} stand={stand} titel={t.zusatzfelder.felderVon(t.zusatzfelder.unterTabs[o])} />,
    })),
  ];
  // Rechte je Sicht (Kennungen wie in `lib/bereiche.ts`): Zinsen, Förderschlüssel, Kennzahlen, Dokumente, eigene Felder, Erweiterungen.
  const erlaubt = new Set(useSichtbar("beteiligung", [...lage, ...bewertung, ...kennzahlen, ...kapital, ...zahlungen, ...ablage, ...stammdaten].map((x) => ({ id: x.recht ?? x.id }))).map((x) => x.id));
  const frei = (liste: AktenSicht[]) => liste.filter((x) => erlaubt.has(x.recht ?? x.id));
  // Stand der Abschnitte in der Seitenleiste: der nächste Bewertungsschritt im Quartal am Abschnitt Wert, eingereichte Werte am Abschnitt Kennzahlen.
  const wertStatus = naechster && naechster.schritt !== "abfragePruefen" && naechster.schritt !== "planen"
    ? { art: "offen" as const, label: t.tabs.statusOffen(String(naechster.eintrag.label)) } : undefined;
  const kennzahlenStatus = quartalsZeile?.abfrage?.status === "eingereicht" ? { art: "warnung" as const, label: t.tabs.statusWerteZuPruefen } : undefined;
  const orte: AktenOrt[] = [
    { id: "uebersicht", label: t.tabs.lage, icon: <HouseIcon />, sichten: frei(lage) },
    { id: "bewertung", label: t.tabs.gruppeWert, icon: <ScalesIcon />, status: wertStatus, sichten: frei(bewertung) },
    { id: "kennzahlen", label: t.tabs.kennzahlen, icon: <ChartLineUpIcon />, status: kennzahlenStatus, sichten: frei(kennzahlen) },
    { id: "kapitaltabelle", label: t.tabs.kapital, icon: <ChartPieSliceIcon />, zaehler: rundenAnzahl || undefined, sichten: frei(kapital) },
    { id: "zahlungen", label: t.tabs.zahlungen, icon: <CoinsIcon />, sichten: frei(zahlungen) },
    { id: "ablage", label: t.tabs.gruppeAblage, icon: <FileTextIcon />, sichten: frei(ablage) },
    { id: "stammdaten", label: t.tabs.gruppeStammdaten, icon: <ListIcon />, sichten: frei(stammdaten), sprungmarken: true },
  ].filter((o) => o.sichten.length > 0);

  // Beteiligungen desselben Fonds für den Umschalter im Kopf der Leiste (sortiert nach Namen).
  const uebersichtDesFonds = useQuery({ ...fondsUebersicht(d.fonds.id), staleTime: 60_000 });
  const geschwister = [...(uebersichtDesFonds.data?.beteiligungen ?? [])].sort((x, y) => x.organisation.name.localeCompare(y.organisation.name, sprache));
  const hatOrt = (ort: string) => orte.some((o) => o.id === ort);

  const oben = (ortId: string, zeitlinie?: ReactNode) => (
    <>
      {stand ? <Hinweis>{t.wissensstand.ansichtMit(formatWissensstand(stand, sprache))}</Hinweis> : null}
      <RegisterHinweise beteiligungId={d.beteiligung.id} organisationId={d.organisation.id} />
      {ortId === "uebersicht" ? (
        <>
          <KennzahlenReihe aria-label={b.kennzahlen} fussnote={b.kennzahlenStichtag(formatDatum(d.stichtag, sprache))}>
            {REIHENFOLGE.map((name) => (
              <Kennzahl key={name} titel={titelInSicht(name)} wert={kennzahlWert(name)} herkunftLabel={betragName(name) ? b.exaktAnzeigen(titelInSicht(name)) : undefined} hervorgehoben={name === "multiple"} onZiel={KENNZAHL_ZIEL[name] && hatOrt(KENNZAHL_ZIEL[name]![0]) ? () => springe(KENNZAHL_ZIEL[name]![0], KENNZAHL_ZIEL[name]![1], KENNZAHL_FILTER[name]) : undefined} onHerkunft={() => setHerkunft(name)} />
            ))}
          </KennzahlenReihe>
          {/* Verlauf, daneben als Nächstes der Schritt des Quartals (nur in der aktuellen Sicht, nicht beim Wissensstand eines früheren Zeitpunkts). */}
          <div className="app-zeitlinie-reihe app-zeitlinie-reihe--mit-schritt">
            {zeitlinie}
            {stand ? null : (
              <div className="app-naechstes">
                <h2 className="cw-t-untertitel">{t.zeitlinie.alsNaechstes}</h2>
                <Quartalsband ablauf={ablauf} fondsId={d.fonds.id} beteiligungId={d.beteiligung.id} datum={quartalsende}
                  umleiten={{ freigeben: () => springe("bewertung", "bewertungen"), bewerten: () => { setBogenZu(false); springe("bewertung", "bewertungen"); } }} />
              </div>
            )}
          </div>
        </>
      ) : null}
      <NurLesen fondsId={d.fonds.id} bereich="portfolio" />
    </>
  );

  const zeitbezug = (
    <StichtagMenue
      fondsId={d.fonds.id}
      stichtag={d.stichtag}
      onStichtag={(stichtag) => aendern({ search: (alt) => ({ ...alt, stichtag }), replace: true })}
      stand={stand}
      onStand={(neu) => aendern({ search: (alt) => ({ ...alt, stand: neu }), replace: true })}
      zusatz={ws && zeigeLeiste ? <Waehrungsleiste sicht={sicht} suche={suche} waehrungen={ws.waehrungen} onAendern={aendereSicht} luecken={sichtLuecken} kurse={sichtKurse} mitStand={Boolean(stand)} /> : undefined}
      zusatzKurz={ws && zeigeLeiste ? (sicht === "haus" ? t.waehrung.sichtHaus(ws.waehrungen.haus ?? "") : t.waehrung.sichten[sicht as "lokal" | "fonds" | "vergleich"]) : undefined}
    />
  );

  const aktionenMit = (firma: MenueEintrag[]) => {
    const bericht: MenueEintrag[] = mitBerichten ? [{ id: "quartalsbericht", label: b.quartalsbericht, href: quartalsberichtUrl(d.beteiligung.id, { sprache, stichtag: d.stichtag, ...(stand ? { stand } : {}) }), extern: true }] : [];
    const weitere = [...bericht, ...firma.map((e, i) => (i === 0 && bericht.length > 0 ? { ...e, trennerDavor: true } : e))];
    return <InstrumentAktionen beteiligungId={d.beteiligung.id} schreibgeschuetzt={lesend || !schreiben} weitere={weitere} />;
  };
  const aktionen = aktionenMit([]);

  const dialoge = (
    <>
      {storno ? (
        <Suspense fallback={null}>
          <StornoDialog vorgang={storno} onSchliessen={() => setStorno(null)} />
        </Suspense>
      ) : null}
      {belegFuer ? <BelegPanel art={belegArt(belegFuer)} bezugArt="vorgang" bezugId={belegFuer.id} fondsId={d.fonds.id} onSchliessen={() => setBelegFuer(null)} /> : null}
      {felderPanel ? (
        <Seitenpanel titel={felderPanel.titel} onSchliessen={() => setFelderPanel(null)}>
          <h2 className="cw-t-untertitel">{felderPanel.titel}</h2>
          <Zusatzfelder objekt={felderPanel.objekt} id={felderPanel.id} fondsId={d.fonds.id} stand={stand} ohneKopf />
        </Seitenpanel>
      ) : null}
      {offen && herkunft ? <HerkunftDialog titel={b[herkunft]} stichtag={d.stichtag} schritte={offen.schritte}
        hinweis={exakterBetrag?.wert != null ? <Fakten eintraege={[{ label: b.exakterBetrag, wert: formatBetragMitCent(exakterBetrag.wert, sprache, exakterBetrag.waehrung) }]} /> : undefined}
        quellen={herkunft === "bewertung" ? fundstellenLinks(d.fundstellen, "bewertung", t.dokumente.fundstelle.aus) : []} onSchliessen={() => setHerkunft(null)} /> : null}
    </>
  );

  return {
    d,
    orte,
    status: <Status variante={STATUS_VARIANTE[d.beteiligung.status] ?? "entwurf"}>{aufzaehlung(t.beteiligungStatus, d.beteiligung.status)}</Status>,
    zeitbezug,
    aktionen,
    aktionenMit,
    oben,
    dialoge,
    geschwister,
    lesend,
  };
}

function Abschnitt({ id, titel, aktionen, children }: { id: string; titel: string; aktionen?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-karte">
      <div className="app-karte__kopf">
        <h2 id={`abschnitt-${id}`} className="cw-t-untertitel app-karte__titel">
          {titel}
        </h2>
        {aktionen}
      </div>
      {children}
    </section>
  );
}

/** Lädt die Abschnitte einer Position und gibt sie an `children` (für Seiten, die die Position nur bei Bedarf und erst nachgeladen zeigen). */
export function PositionLaden({ children, ...rest }: Parameters<typeof usePositionsakte>[0] & { children: (p: Positionsakte) => ReactNode }) {
  return <>{children(usePositionsakte(rest))}</>;
}
