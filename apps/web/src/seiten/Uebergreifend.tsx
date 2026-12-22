import { lazy, Suspense, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, type InfiniteData, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Auswahl, Button, formatDatum, Leer, Seitenkopf, Status, Tabelle, Werkzeugleiste, type StatusVariante, type TabelleSpalte } from "@carraway/ui";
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
import { StichtagFilter } from "../komponenten/StichtagFilter";
import { Skelettzeilen } from "../komponenten/Skelett";
import { aufzaehlung, useSprache, useT, mitTexten } from "../i18n";
import { useRechte } from "../lib/rechte";
import { periodeKurz } from "../lib/kennzahlen";
import { stufenNamen } from "../lib/berichte";
import { zeitraumText } from "./Meldungen";
import { FondsZuerst } from "../komponenten/FondsZuerst";

const NeueAbfrage = lazy(() => mitTexten(import("./Kennzahlenabfragen"), "mail").then((m) => ({ default: m.NeueAbfrage })));
const BerichtDialog = lazy(() => import("../komponenten/BerichteListe").then((m) => ({ default: m.BerichtDialog })));
const NeuerLaufImFonds = lazy(() => import("./Meldungen").then((m) => ({ default: m.NeuerLaufImFonds })));

/**
 * Listen über alle Fonds (Entscheidung 530): Bewertungen zum Stichtag, Kennzahlenabfragen, Berichte und Meldungen. Der Server zeigt nur Fonds, an denen
 * die Person den Bereich hat, und liefert seitenweise. Die Listen lesen nur; Einzelfreigaben bleiben auf der Seite je Fonds bzw. im Vorgang.
 * Den Fonds wählt der Umschalter der Leiste; er öffnet die Seite des Fonds, damit es zu jeder Liste genau eine Adresse je Fonds gibt. Der Stichtag `asOf`
 * (Link von Quartal, Entscheidung 533) grenzt auf ein Quartalsende ein; Sammelaktionen je Stufe stehen auf Quartal (Entscheidung 536).
 */

const FREIGABE_STATUS: Record<string, StatusVariante> = { entwurf: "entwurf", geprueft: "pruefung", freigegeben: "freigegeben" };
const ABFRAGE_STATUS: Record<string, StatusVariante> = { offen: "pruefung", eingereicht: "pruefung", bestaetigt: "freigegeben", widerrufen: "fehlt" };

/** Kopf, Filter (Status und Stichtag bleiben in der Adresse), Tabelle und „Weitere laden“. */
function Liste<Z, S extends { daten: Z[] }>({ titel, beschreibung, statusFilter, abfrage, tabelle, spalten, schluessel, leer, vorher, neu }: {
  titel: string;
  beschreibung: string;
  statusFilter: ReactNode;
  abfrage: UseInfiniteQueryResult<InfiniteData<S>>;
  tabelle: string;
  spalten: TabelleSpalte<Z>[];
  schluessel: (z: Z) => string;
  leer: ReactNode;
  vorher?: ReactNode;
  /** Hauptaktion der Liste: Anlegen mit der Wahl des Fonds davor. Zur Wahl stehen die Fonds mit Schreibrecht im Bereich. */
  neu?: { titel: string; bereich: string; dialog: (fondsId: string, schliessen: () => void) => ReactNode };
}) {
  const t = useT();
  const u = t.tabs.uebergreifend;
  const { darf } = useRechte();
  const fonds = useQuery(fondsListe());
  const anlegbar = neu ? (fonds.data ?? []).filter((f) => darf("bearbeiter", f.id, neu.bereich)) : [];
  const [offen, setOffen] = useState(false);
  const zeilen = abfrage.data?.pages.flatMap((s) => s.daten) ?? [];
  if (fonds.data?.length === 0) return <KeinFonds titel={titel} />;
  return (
    <div className="app-seite">
      <Seitenkopf titel={titel} meta={beschreibung} aktionen={neu && anlegbar.length > 0 ? <Button onClick={() => setOffen(true)}>{neu.titel}</Button> : undefined} />
      {vorher}
      <Werkzeugleiste aria-label={u.filter}>
        {statusFilter}
        <StichtagFilter />
      </Werkzeugleiste>
      {abfrage.error ? <FehlerHinweis fehler={abfrage.error} /> : null}
      {abfrage.isPending ? <Skelettzeilen anzahl={5} /> : <Tabelle dicht beschriftung={tabelle} spalten={spalten} zeilen={zeilen} zeilenSchluessel={schluessel} leer={leer} />}
      {offen && neu ? (
        <FondsZuerst titel={neu.titel} fonds={anlegbar} onSchliessen={() => setOffen(false)}>
          {(fondsId) => <Suspense fallback={null}>{neu.dialog(fondsId, () => { setOffen(false); void abfrage.refetch(); })}</Suspense>}
        </FondsZuerst>
      ) : null}
      {abfrage.hasNextPage ? (
        <div>
          <Button variante="sekundaer" beschaeftigt={abfrage.isFetchingNextPage} onClick={() => void abfrage.fetchNextPage()}>
            {abfrage.isFetchingNextPage ? u.laedt : u.mehr}
          </Button>
        </div>
      ) : null}
    </div>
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
    {
      schluessel: "fonds",
      kopf: t.tabs.uebergreifend.fonds,
      zeilenZiel: true,
      zelle: (z) => (
        <Link className="cw-tabelle__name" to="/funds/$fundId/valuation-round" params={{ fundId: z.fondsId }} search={{ stichtag: z.stichtag }} aria-label={b.oeffnenFuer(z.kurzname ?? z.fondsName, formatDatum(z.stichtag, sprache))}>
          {z.kurzname ?? z.fondsName}
        </Link>
      ),
    },
    { schluessel: "stichtag", kopf: b.stichtag, zelle: (z) => <span className="app-zahl">{formatDatum(z.stichtag, sprache)}</span> },
    { schluessel: "anzahl", kopf: b.anzahl, zahl: true, zelle: (z) => z.anzahl },
    { schluessel: "entwuerfe", kopf: b.entwuerfe, zahl: true, zelle: (z) => (z.entwuerfe > 0 ? <Status variante="pruefung">{z.entwuerfe}</Status> : z.entwuerfe) },
    { schluessel: "freigegeben", kopf: b.freigegeben, zahl: true, zelle: (z) => z.freigegeben },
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
      abfrage={abfrage}
      tabelle={b.tabelle}
      spalten={spalten}
      schluessel={(z) => `${z.fondsId}/${z.stichtag}`}
      leer={<Leer titel={b.keine} beschreibung={b.keineHilfe} filterZuruecksetzen={suche.status || suche.stichtag ? () => void navigate({ search: {}, replace: true }) : undefined} />}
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
    {
      schluessel: "firma",
      kopf: a.firma,
      zeilenZiel: true,
      zelle: (z) => (
        // Genau diese Abfrage, im Quartal ihres Endes.
        <Link className="cw-tabelle__name" to="/funds/$fundId/metrics" params={{ fundId: z.fondsId }} search={{ abfrageId: z.id, stichtag: z.periodeEnde }}>
          {z.organisation}
        </Link>
      ),
    },
    { schluessel: "fonds", kopf: t.tabs.uebergreifend.fonds, zelle: (z) => z.kurzname ?? z.fondsName },
    { schluessel: "zeitraum", kopf: a.zeitraum, zelle: (z) => periodeKurz(z.periodeBeginn, z.periodeEnde) },
    { schluessel: "faellig", kopf: a.faellig, zelle: (z) => <span className="app-zahl">{formatDatum(z.faelligAm, sprache)}</span> },
    { schluessel: "status", kopf: t.tabs.uebergreifend.status, zelle: (z) => <Status variante={ABFRAGE_STATUS[z.status] ?? "entwurf"}>{aufzaehlung(t.kennzahlen.fonds.abfrageStatus, z.status)}</Status> },
    { schluessel: "hinweis", kopf: a.hinweis, zelle: (z) => hinweis(z) },
  ];
  return (
    <Liste
      titel={a.titel}
      beschreibung={a.beschreibung}
      neu={{ bereich: "kennzahlen", titel: t.kennzahlen.fonds.neuAnlegen, dialog: (fondsId, schliessen) => <NeueAbfrage fondsId={fondsId} onSchliessen={schliessen} /> }}
      abfrage={abfrage}
      tabelle={a.tabelle}
      spalten={spalten}
      schluessel={(z) => z.id}
      leer={<Leer titel={a.keine} beschreibung={a.keineHilfe} filterZuruecksetzen={suche.status || suche.stichtag ? () => void navigate({ search: {}, replace: true }) : undefined} />}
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
    { schluessel: "fonds", kopf: u.fonds, zelle: (z) => (z.fondsId ? fondsName(z.fondsId) ?? t.gemeinsam.keinWert : t.gemeinsam.keinWert) },
    {
      schluessel: "art",
      kopf: l.spalten.art,
      zeilenZiel: true,
      zelle: (z) => (
        <Link className="cw-tabelle__name" to="/reports/$id" params={{ id: z.id }} aria-label={l.oeffnen(aufzaehlung(t.bericht.art, z.art), z.stichtag ? formatDatum(z.stichtag, sprache) : "")}>
          {aufzaehlung(t.bericht.art, z.art)}
        </Link>
      ),
    },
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
  ];
  return (
    <Liste
      titel={u.berichte.titel}
      beschreibung={u.berichte.beschreibung}
      neu={{ bereich: "berichte", titel: t.bericht.liste.anlegen, dialog: (fondsId, schliessen) => <BerichtDialog fondsId={fondsId} stichtag={suche.stichtag} stand={undefined} onSchliessen={schliessen} /> }}
      abfrage={abfrage}
      tabelle={u.berichte.tabelle}
      spalten={spalten}
      schluessel={(z) => z.id}
      leer={<Leer titel={u.berichte.keine} beschreibung={u.berichte.keineHilfe} filterZuruecksetzen={suche.status || suche.stichtag ? () => void navigate({ search: {}, replace: true }) : undefined} />}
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
    { schluessel: "fonds", kopf: u.fonds, zelle: (l) => fondsName(l.fondsId) ?? t.gemeinsam.keinWert },
    { schluessel: "zeitraum", kopf: f.spalten.zeitraum, zelle: (l) => zeitraumText(l.periodeKennung, sprache) },
    {
      schluessel: "definition",
      kopf: f.spalten.definition,
      zeilenZiel: true,
      zelle: (l) => (
        <Link className="cw-tabelle__name" to="/filings/$id" params={{ id: l.id }} aria-label={f.oeffnenFuer(bezeichnung(l), zeitraumText(l.periodeKennung, sprache))}>
          {bezeichnung(l)}
        </Link>
      ),
    },
    { schluessel: "status", kopf: f.spalten.status, zelle: (l) => <Status variante={FREIGABE_STATUS[l.status] ?? "entwurf"}>{aufzaehlung(t.melde.status, l.status)}</Status> },
    {
      schluessel: "stufe",
      kopf: f.spalten.stufe,
      zelle: (l) => {
        const stufen = l.freigabestufen as string[];
        return l.status === "freigegeben" ? f.alleStufen : f.stufe(l.naechsteStufe + 1, stufen.length, stufen[l.naechsteStufe] ?? "");
      },
    },
  ];
  return (
    <Liste
      titel={u.meldungen.titel}
      beschreibung={u.meldungen.beschreibung}
      neu={{ bereich: "meldewesen", titel: t.melde.fonds.neu.knopf, dialog: (fondsId, schliessen) => <NeuerLaufImFonds fondsId={fondsId} onSchliessen={schliessen} /> }}
      abfrage={abfrage}
      tabelle={u.meldungen.tabelle}
      spalten={spalten}
      schluessel={(l) => l.id}
      leer={<Leer titel={u.meldungen.keine} beschreibung={u.meldungen.keineHilfe} filterZuruecksetzen={suche.status || suche.stichtag ? () => void navigate({ search: {}, replace: true }) : undefined} />}
      statusFilter={<StatusAuswahl wert={suche.status} werte={FREIGABE_WERTE} text={(s) => aufzaehlung(t.melde.status, s)} onWahl={(status) => void navigate({ search: (s) => ({ ...s, status }), replace: true })} />}
    />
  );
}
