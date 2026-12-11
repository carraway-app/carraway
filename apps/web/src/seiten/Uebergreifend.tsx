import type { ReactNode } from "react";
import { useInfiniteQuery, useQuery, type InfiniteData, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Auswahl, Button, Etikett, formatDatum, Seitenkopf, Status, Tabelle, Werkzeugleiste, type StatusVariante, type TabelleSpalte } from "@carraway/ui";
import { fondsListe } from "../api/abfragen-kern";
import { KeinFonds } from "./Platzhalter";
import {
  abfragenUebergreifend,
  berichteUebergreifend,
  bewertungenUebergreifend,
  laeufeUebergreifend,
  type AbfrageZeile,
  type BerichtZeile,
  type LaufZeile,
  type StichtagZeile,
} from "../api/uebergreifend";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { useRechte } from "../lib/rechte";
import { periodeKurz } from "../lib/kennzahlen";
import { stufenNamen } from "../lib/berichte";
import { zeitraumText } from "./Meldungen";

/**
 * Listen über alle Fonds (Entscheidung 530): Bewertungen zum Stichtag, Kennzahlenabfragen, Berichte und Meldungen. Der Server zeigt nur Fonds, an denen
 * die Person den Bereich hat, und liefert seitenweise. Die Listen lesen nur; Einzelfreigaben bleiben auf der Seite je Fonds bzw. im Vorgang.
 * Ein Fonds im Filter öffnet die Seite des Fonds (Adresse je Fonds), damit es zu jeder Liste genau eine Adresse je Fonds gibt. Der Stichtag `asOf`
 * (Link von Quartal, Entscheidung 533) grenzt auf ein Quartalsende ein; Sammelaktionen je Stufe stehen auf Quartal (Entscheidung 536).
 */

type FondsZiel = "/funds/$fundId/valuation-round" | "/funds/$fundId/metrics" | "/funds/$fundId/reports" | "/funds/$fundId/filings";
const FREIGABE_STATUS: Record<string, StatusVariante> = { entwurf: "entwurf", geprueft: "pruefung", freigegeben: "freigegeben" };
const ABFRAGE_STATUS: Record<string, StatusVariante> = { offen: "pruefung", eingereicht: "pruefung", bestaetigt: "freigegeben", widerrufen: "fehlt" };

/** Kopf, Filter (Fonds wechselt auf die Seite des Fonds, Status bleibt in der Adresse), Tabelle und „Weitere laden“. */
function Liste<Z, S extends { daten: Z[] }>({ titel, beschreibung, fondsZiel, bereich, statusFilter, abfrage, tabelle, spalten, schluessel, leer, vorher }: {
  titel: string;
  beschreibung: string;
  fondsZiel: FondsZiel;
  /** Bereich der Liste: Der Filter bietet nur Fonds an, an denen die Person ihn hat. */
  bereich: string;
  statusFilter: ReactNode;
  abfrage: UseInfiniteQueryResult<InfiniteData<S>>;
  tabelle: string;
  spalten: TabelleSpalte<Z>[];
  schluessel: (z: Z) => string;
  leer: string;
  vorher?: ReactNode;
}) {
  const t = useT();
  const u = t.tabs.uebergreifend;
  const navigate = useNavigate();
  const { darf } = useRechte();
  const fonds = useQuery(fondsListe());
  const waehlbar = (fonds.data ?? []).filter((f) => darf("betrachter", f.id, bereich));
  const zeilen = abfrage.data?.pages.flatMap((s) => s.daten) ?? [];
  if (fonds.data?.length === 0) return <KeinFonds titel={titel} />;
  return (
    <div className="app-seite">
      <Seitenkopf titel={titel} meta={beschreibung} />
      {vorher}
      <Werkzeugleiste aria-label={u.filter}>
        <Auswahl label={u.fonds} kompakt value="" onChange={(e) => e.target.value && void navigate({ to: fondsZiel, params: { fundId: e.target.value } })}>
          <option value="">{u.alleFonds}</option>
          {waehlbar.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Auswahl>
        {statusFilter}
        <StichtagFilter />
      </Werkzeugleiste>
      {abfrage.error ? <FehlerHinweis fehler={abfrage.error} /> : null}
      {abfrage.isPending ? <Skelettzeilen anzahl={5} /> : <Tabelle dicht beschriftung={tabelle} spalten={spalten} zeilen={zeilen} zeilenSchluessel={schluessel} leer={leer} />}
      {abfrage.hasNextPage ? (
        <div>
          <Button variante="sekundaer" disabled={abfrage.isFetchingNextPage} onClick={() => void abfrage.fetchNextPage()}>
            {abfrage.isFetchingNextPage ? u.laedt : u.mehr}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Stichtag aus der Adresse (Link von Quartal): als Hinweis mit „Entfernen“, damit die Zahl der Liste nachvollziehbar bleibt. */
function StichtagFilter() {
  const t = useT();
  const sprache = useSprache();
  const navigate = useNavigate();
  const stichtag = useSearch({ strict: false, select: (s: { stichtag?: string }) => s.stichtag });
  if (!stichtag) return null;
  const u = t.tabs.uebergreifend;
  return (
    <span className="app-uebergreifend__stichtag">
      <Etikett>{u.stichtag(formatDatum(stichtag, sprache))}</Etikett>
      <Button variante="ruhig" groesse="s" onClick={() => void navigate({ to: ".", search: (s: Record<string, unknown>) => ({ ...s, stichtag: undefined }), replace: true })}>
        {u.stichtagEntfernen}
      </Button>
    </span>
  );
}

/** Fonds der Zeile als Link auf dieselbe Liste im Fonds (die Übersicht bräuchte den Bereich Portfolio); Kurzname, wenn vorhanden. */
function FondsZelle({ id, name, ziel }: { id: string; name: string | undefined; ziel: FondsZiel }) {
  return (
    <Link to={ziel} params={{ fundId: id }}>
      {name ?? id}
    </Link>
  );
}

/** Namen der Fonds für Listen, deren Zeilen nur die Kennung tragen. */
function useFondsNamen() {
  const fonds = useQuery(fondsListe());
  const namen = new Map((fonds.data ?? []).map((f) => [f.id, f.kurzname ?? f.name]));
  return (id: string) => namen.get(id);
}

function StatusAuswahl<W extends string>({ wert, werte, text, onWahl }: { wert: W | undefined; werte: readonly W[]; text: (w: W) => string; onWahl: (w: W | undefined) => void }) {
  const u = useT().tabs.uebergreifend;
  return (
    <Auswahl label={u.status} kompakt value={wert ?? ""} onChange={(e) => onWahl((e.target.value || undefined) as W | undefined)}>
      <option value="">{u.jederStatus}</option>
      {werte.map((w) => (
        <option key={w} value={w}>
          {text(w)}
        </option>
      ))}
    </Auswahl>
  );
}

// Bewertungen ---------------------------------------------------------------------------------------------------------------

const bewertungenRoute = getRouteApi("/valuations");

export function BewertungenUebergreifendSeite() {
  const t = useT();
  const sprache = useSprache();
  const b = t.tabs.uebergreifend.bewertungen;
  const suche = bewertungenRoute.useSearch();
  const navigate = bewertungenRoute.useNavigate();
  const abfrage = useInfiniteQuery(bewertungenUebergreifend({ status: suche.status, stichtag: suche.stichtag }));
  const wartend = abfrage.data?.pages[0]?.pendingValuations ?? [];
  const spalten: TabelleSpalte<StichtagZeile>[] = [
    { schluessel: "fonds", kopf: t.tabs.uebergreifend.fonds, zelle: (z) => <FondsZelle id={z.fondsId} name={z.kurzname ?? z.fondsName} ziel="/funds/$fundId/valuation-round" /> },
    { schluessel: "stichtag", kopf: b.stichtag, zelle: (z) => <span className="app-zahl">{formatDatum(z.stichtag, sprache)}</span> },
    { schluessel: "anzahl", kopf: b.anzahl, zahl: true, zelle: (z) => z.anzahl },
    { schluessel: "entwuerfe", kopf: b.entwuerfe, zahl: true, zelle: (z) => (z.entwuerfe > 0 ? <Status variante="pruefung">{z.entwuerfe}</Status> : z.entwuerfe) },
    { schluessel: "freigegeben", kopf: b.freigegeben, zahl: true, zelle: (z) => z.freigegeben },
    {
      schluessel: "aktion",
      kopf: "",
      zelle: (z) => (
        <Link to="/funds/$fundId/valuation-round" params={{ fundId: z.fondsId }} search={{ stichtag: z.stichtag }} aria-label={b.oeffnenFuer(z.fondsName, formatDatum(z.stichtag, sprache))}>
          {t.tabs.uebergreifend.oeffnen}
        </Link>
      ),
    },
  ];
  const vorher = wartend.length ? (
    <section className="app-karte" aria-label={b.wartend}>
      <h2 className="cw-t-untertitel app-karte__titel">{b.wartend}</h2>
      <ul className="app-liste-klein">
        {wartend.map((v) => (
          <li key={v.id}>
            <Link to="/funds/$fundId/valuation-round" params={{ fundId: v.fondsId }} search={{ stichtag: v.asOfDate, freigabe: true }}>
              {v.unternehmen} · {v.fondsName} · {formatDatum(v.asOfDate, sprache)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
  return (
    <Liste
      titel={b.titel}
      beschreibung={b.beschreibung}
      fondsZiel="/funds/$fundId/valuation-round"
      bereich="portfolio"
      abfrage={abfrage}
      tabelle={b.tabelle}
      spalten={spalten}
      schluessel={(z) => `${z.fondsId}/${z.stichtag}`}
      leer={b.keine}
      vorher={vorher}
      statusFilter={<StatusAuswahl wert={suche.status} werte={["offen"] as const} text={() => b.nurOffen} onWahl={(status) => void navigate({ search: (s) => ({ ...s, status }), replace: true })} />}
    />
  );
}

// Kennzahlenabfragen --------------------------------------------------------------------------------------------------------

const abfragenRoute = getRouteApi("/metric-requests");
const ABFRAGE_WERTE = ["offen", "eingereicht", "bestaetigt", "widerrufen"] as const;

export function AbfragenUebergreifendSeite() {
  const t = useT();
  const sprache = useSprache();
  const a = t.tabs.uebergreifend.abfragen;
  const suche = abfragenRoute.useSearch();
  const navigate = abfragenRoute.useNavigate();
  const abfrage = useInfiniteQuery(abfragenUebergreifend({ status: suche.status, stichtag: suche.stichtag }));
  const hinweis = (z: AbfrageZeile) => (z.abgelaufen ? a.abgelaufen : z.erinnerung === "ueberfaellig" ? a.ueberfaellig : z.erinnerung === "bald" ? a.bald : "");
  const spalten: TabelleSpalte<AbfrageZeile>[] = [
    { schluessel: "fonds", kopf: t.tabs.uebergreifend.fonds, zelle: (z) => <FondsZelle id={z.fondsId} name={z.kurzname ?? z.fondsName} ziel="/funds/$fundId/metrics" /> },
    { schluessel: "firma", kopf: a.firma, zelle: (z) => z.organisation },
    { schluessel: "zeitraum", kopf: a.zeitraum, zelle: (z) => periodeKurz(z.periodeBeginn, z.periodeEnde) },
    { schluessel: "faellig", kopf: a.faellig, zelle: (z) => <span className="app-zahl">{formatDatum(z.faelligAm, sprache)}</span> },
    { schluessel: "status", kopf: t.tabs.uebergreifend.status, zelle: (z) => <Status variante={ABFRAGE_STATUS[z.status] ?? "entwurf"}>{aufzaehlung(t.kennzahlen.fonds.abfrageStatus, z.status)}</Status> },
    { schluessel: "hinweis", kopf: a.hinweis, zelle: (z) => hinweis(z) },
    {
      schluessel: "aktion",
      kopf: "",
      zelle: (z) => (
        <Link to="/funds/$fundId/metrics" params={{ fundId: z.fondsId }}>
          {t.tabs.uebergreifend.oeffnen}
        </Link>
      ),
    },
  ];
  return (
    <Liste
      titel={a.titel}
      beschreibung={a.beschreibung}
      fondsZiel="/funds/$fundId/metrics"
      bereich="kennzahlen"
      abfrage={abfrage}
      tabelle={a.tabelle}
      spalten={spalten}
      schluessel={(z) => z.id}
      leer={a.keine}
      statusFilter={<StatusAuswahl wert={suche.status} werte={ABFRAGE_WERTE} text={(s) => aufzaehlung(t.kennzahlen.fonds.abfrageStatus, s)} onWahl={(status) => void navigate({ search: (s) => ({ ...s, status }), replace: true })} />}
    />
  );
}

// Berichte und Meldungen ----------------------------------------------------------------------------------------------------

const FREIGABE_WERTE = ["entwurf", "geprueft", "freigegeben"] as const;
const berichteRoute = getRouteApi("/reports");

export function BerichteUebergreifendSeite() {
  const t = useT();
  const sprache = useSprache();
  const u = t.tabs.uebergreifend;
  const l = t.bericht.liste;
  const suche = berichteRoute.useSearch();
  const navigate = berichteRoute.useNavigate();
  const fondsName = useFondsNamen();
  const abfrage = useInfiniteQuery(berichteUebergreifend({ status: suche.status, stichtag: suche.stichtag }));
  const spalten: TabelleSpalte<BerichtZeile>[] = [
    { schluessel: "fonds", kopf: u.fonds, zelle: (z) => (z.fondsId ? <FondsZelle id={z.fondsId} name={fondsName(z.fondsId)} ziel="/funds/$fundId/reports" /> : t.gemeinsam.keinWert) },
    { schluessel: "art", kopf: l.spalten.art, zelle: (z) => aufzaehlung(t.bericht.art, z.art) },
    { schluessel: "stichtag", kopf: l.spalten.stichtag, zelle: (z) => (z.stichtag ? <span className="app-zahl">{formatDatum(z.stichtag, sprache)}</span> : t.gemeinsam.keinWert) },
    { schluessel: "status", kopf: l.spalten.status, zelle: (z) => <Status variante={FREIGABE_STATUS[z.status] ?? "entwurf"}>{aufzaehlung(t.bericht.status, z.status)}</Status> },
    {
      schluessel: "stufe",
      kopf: l.spalten.stufe,
      zelle: (z) => {
        const stufen = stufenNamen(z);
        const name = stufen[z.naechsteStufe];
        return z.status === "freigegeben" || name === undefined ? l.abgeschlossen : l.stufe(z.naechsteStufe + 1, stufen.length, name);
      },
    },
    {
      schluessel: "aktion",
      kopf: l.spalten.aktion,
      zelle: (z) => (
        <Link to="/reports/$id" params={{ id: z.id }} aria-label={l.oeffnen(aufzaehlung(t.bericht.art, z.art), z.stichtag ? formatDatum(z.stichtag, sprache) : "")}>
          {l.oeffnenKurz}
        </Link>
      ),
    },
  ];
  return (
    <Liste
      titel={u.berichte.titel}
      beschreibung={u.berichte.beschreibung}
      fondsZiel="/funds/$fundId/reports"
      bereich="berichte"
      abfrage={abfrage}
      tabelle={u.berichte.tabelle}
      spalten={spalten}
      schluessel={(z) => z.id}
      leer={u.berichte.keine}
      statusFilter={<StatusAuswahl wert={suche.status} werte={FREIGABE_WERTE} text={(s) => aufzaehlung(t.bericht.status, s)} onWahl={(status) => void navigate({ search: (s) => ({ ...s, status }), replace: true })} />}
    />
  );
}

const meldungenRoute = getRouteApi("/filings");

export function MeldungenUebergreifendSeite() {
  const t = useT();
  const sprache = useSprache();
  const u = t.tabs.uebergreifend;
  const f = t.melde.fonds.laeufe;
  const suche = meldungenRoute.useSearch();
  const navigate = meldungenRoute.useNavigate();
  const fondsName = useFondsNamen();
  const abfrage = useInfiniteQuery(laeufeUebergreifend({ status: suche.status, stichtag: suche.stichtag }));
  const bezeichnung = (l: LaufZeile) => (sprache === "de" ? l.bezeichnungDe : l.bezeichnungEn);
  const spalten: TabelleSpalte<LaufZeile>[] = [
    { schluessel: "fonds", kopf: u.fonds, zelle: (l) => <FondsZelle id={l.fondsId} name={fondsName(l.fondsId)} ziel="/funds/$fundId/filings" /> },
    { schluessel: "zeitraum", kopf: f.spalten.zeitraum, zelle: (l) => zeitraumText(l.periodeKennung, sprache) },
    { schluessel: "definition", kopf: f.spalten.definition, zelle: (l) => bezeichnung(l) },
    { schluessel: "status", kopf: f.spalten.status, zelle: (l) => <Status variante={FREIGABE_STATUS[l.status] ?? "entwurf"}>{aufzaehlung(t.melde.status, l.status)}</Status> },
    {
      schluessel: "stufe",
      kopf: f.spalten.stufe,
      zelle: (l) => {
        const stufen = l.freigabestufen as string[];
        return l.status === "freigegeben" ? f.alleStufen : f.stufe(l.naechsteStufe + 1, stufen.length, stufen[l.naechsteStufe] ?? "");
      },
    },
    {
      schluessel: "aktion",
      kopf: f.spalten.aktion,
      zelle: (l) => (
        <Link to="/filings/$id" params={{ id: l.id }} aria-label={f.oeffnenFuer(bezeichnung(l), zeitraumText(l.periodeKennung, sprache))}>
          {f.oeffnen}
        </Link>
      ),
    },
  ];
  return (
    <Liste
      titel={u.meldungen.titel}
      beschreibung={u.meldungen.beschreibung}
      fondsZiel="/funds/$fundId/filings"
      bereich="meldewesen"
      abfrage={abfrage}
      tabelle={u.meldungen.tabelle}
      spalten={spalten}
      schluessel={(l) => l.id}
      leer={u.meldungen.keine}
      statusFilter={<StatusAuswahl wert={suche.status} werte={FREIGABE_WERTE} text={(s) => aufzaehlung(t.melde.status, s)} onWahl={(status) => void navigate({ search: (s) => ({ ...s, status }), replace: true })} />}
    />
  );
}
