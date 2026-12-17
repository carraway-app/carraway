import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Leer } from "@carraway/ui";
import {
  crmSchluessel,
  ladeAbfrageSeite,
  useDatensatzAendern,
  useListeEintraege,
  useListeEintragFelder,
  useMassenaktion,
  type AbfrageAntwort,
  type AbfrageEingabe,
  type Feld,
  type Liste,
  type Massenaktion,
  type MassenErgebnis,
  type Objekt,
  type Zeile,
} from "../../api/crm";
import { useT } from "../../i18n";
import { FehlerHinweis } from "../FehlerHinweis";
import { Datengitter, type GitterSpalte } from "./Datengitter";
import { GruppierteTabelle } from "./Gruppen";
import { KontaktBoard } from "./KontaktBoard";
import { Massenleiste } from "./Massenleiste";
import { istGruppierbar } from "./Werkzeuge";
import { angeforderteFelder, type AnsichtZustand } from "./zustand";

const SEITE = 100;
const STANDARD_BREITE = 170;
const NAMEN_BREITE = 240;
const DETAIL_PFAD: Record<Objekt, RegExp> = { organisation: /^\/(?:organizations|companies)\/([^/?#]+)$/, person: /^\/people\/([^/?#]+)$/, deal: /^\/deals\/([^/?#]+)$/ };

export interface CrmGitterProps {
  objekt: Objekt;
  /** Ansicht (Felder, Spalten, Sortierung, Filter, Gruppierung) aus `useAnsicht`. */
  z: AnsichtZustand;
  /** Filter, die die Seite vor die Ansicht stellt (zum Beispiel Status und Fonds im Dealflow); sie gelten zusätzlich zum Filter der Ansicht. */
  vorfilter?: NonNullable<AbfrageEingabe["filter"]>["elemente"];
  suche?: string | undefined;
  listeId?: string | undefined;
  /** Listen des Objekts (Ziel der Sammelaktion „zur Liste“). */
  listen: Liste[];
  darfSchreiben: boolean;
  /** Listenfelder darf nur die Besitzerin der Liste oder ein Verwalter ändern. */
  darfListenfelder: boolean;
  /** Gruppierung, die die Seite vorgibt (Dealflow: nach Dealtyp); sonst die der Ansicht. */
  gruppierung?: string | undefined;
  /** Board nach einem Auswahlfeld (Unternehmen und Kontakte); Deals haben ihr Board im Dealflow. */
  mitBoard?: boolean;
  beschriftung: string;
  /** Öffnet einen Datensatz im Detailbereich (Klick auf Zeile oder Namen). */
  onOeffnen: (id: string, ausloeser: HTMLElement | null) => void;
  /** Detailbereich neben der Tabelle; ohne ihn behandelt die Seite Klicks auf Namen selbst. */
  detailId?: string | undefined;
  detail?: (zeile: Zeile | undefined, bezuege: Record<string, string | null>) => ReactNode;
}

/**
 * Tabelle eines CRM-Objekts (Entscheidung 530: eine Liste je Objekt): Datengitter mit eigenen Feldern, Spalten, Sortierung, Gruppen, Sammelaktionen
 * und Bearbeiten in der Zelle. Kontakte zeigen damit Unternehmen und Personen, der Dealflow seine Liste der Deals.
 */
export function CrmGitter({ objekt, z, vorfilter = [], suche, listeId, listen, darfSchreiben, darfListenfelder, gruppierung, mitBoard = false, beschriftung, onOeffnen, detailId, detail }: CrmGitterProps) {
  const t = useT();
  const [auswahl, setAuswahl] = useState<ReadonlySet<string>>(new Set());
  const [ergebnis, setErgebnis] = useState<MassenErgebnis | null>(null);
  const [schreibFehler, setSchreibFehler] = useState<unknown>(null);
  const felderNachSchluessel = useMemo(() => new Map(z.felder.map((f) => [f.schluessel, f])), [z.felder]);
  const spaltenKonfig = z.konfig.spalten;
  const elemente = z.konfig.filter ? [...vorfilter, z.konfig.filter] : vorfilter;
  const basis: AbfrageEingabe = {
    // Ohne Vorfilter bleibt der Filter der Ansicht unverändert (gleicher Schlüssel im Zwischenspeicher wie bisher).
    ...(vorfilter.length === 0 ? (z.konfig.filter ? { filter: z.konfig.filter } : {}) : { filter: { verknuepfung: "und" as const, elemente } }),
    sortierung: z.konfig.sortierung,
    spalten: angeforderteFelder(objekt, z.konfig, z.felder).map((feld) => ({ feld })),
    ...(suche ? { suche } : {}),
    ...(listeId ? { listeId } : {}),
  };
  const schluessel = JSON.stringify([listeId, suche, basis.filter, z.aktuell?.id]);
  useEffect(() => {
    setAuswahl(new Set());
    setErgebnis(null);
  }, [schluessel]);

  // Gruppierung: nur Felder, die es (noch) gibt und die sich gruppieren lassen.
  const gruppeSchluessel = gruppierung ?? (z.art === "tabelle" ? z.konfig.gruppierung : undefined);
  const gruppeFeld = gruppeSchluessel ? felderNachSchluessel.get(gruppeSchluessel) : undefined;
  const gruppiert = gruppeFeld !== undefined && istGruppierbar(gruppeFeld);
  const istBoard = mitBoard && z.art === "kanban";
  const auswahlFelder = z.felder.filter((f) => f.typ === "auswahl" && !f.archiviertAm);
  const boardFeld = istBoard ? (auswahlFelder.find((f) => f.schluessel === z.konfig.gruppierung) ?? auswahlFelder.find((f) => !f.system) ?? auswahlFelder[0]) : undefined;
  const seiten = useInfiniteQuery({
    queryKey: [...crmSchluessel.abfrage(objekt), "seiten", basis],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => ladeAbfrageSeite(objekt, { ...basis, limit: SEITE, offset: pageParam }),
    getNextPageParam: (letzte: AbfrageAntwort, alle: AbfrageAntwort[]) => {
      const n = alle.reduce((s, p) => s + p.daten.length, 0);
      return n < letzte.gesamt ? n : undefined;
    },
    enabled: z.bereit && !gruppiert && !istBoard,
    // Beim Sortieren und Filtern bleibt die alte Tabelle stehen, bis die neue da ist.
    placeholderData: keepPreviousData,
  });
  const zeilen: Zeile[] = seiten.data?.pages.flatMap((p) => p.daten) ?? [];
  const bezuege = useMemo(() => Object.assign({}, ...(seiten.data?.pages.map((p) => p.bezuege) ?? [])) as Record<string, string | null>, [seiten.data]);
  const gesamt = seiten.data?.pages[0]?.gesamt ?? 0;

  const aendern = useDatensatzAendern(objekt);
  const massen = useMassenaktion(objekt);
  const listenEintraege = useListeEintraege(listeId ?? "00000000-0000-4000-8000-000000000000");
  const listenFelder = useListeEintragFelder();

  const spalten: GitterSpalte[] = spaltenKonfig.flatMap((s) => {
    const feld = felderNachSchluessel.get(s.feld);
    return feld ? [{ feld, breite: Math.max(80, Math.min(800, s.breite ?? (feld.schluessel === "name" || feld.schluessel === "titel" ? NAMEN_BREITE : STANDARD_BREITE))) }] : [];
  });
  const sortiere = (feld: string, richtung?: "auf" | "ab" | null) => {
    const aktuell = z.konfig.sortierung.find((s) => s.feld === feld);
    const naechste = richtung === undefined ? (!aktuell ? "auf" : aktuell.richtung === "auf" ? "ab" : null) : richtung;
    z.setzeKonfig({ sortierung: naechste ? [{ feld, richtung: naechste }] : [] });
  };
  const breite = (feld: string, neu: number) => z.setzeKonfig({ spalten: spaltenKonfig.map((s) => (s.feld === feld ? { ...s, breite: Math.max(80, Math.min(800, Math.round(neu))) } : s)) });
  // Spalte im Tabellenkopf verschoben: `nach` zählt in den angezeigten Spalten; Einträge zu unbekannten Feldern bleiben hinten.
  const verschiebe = (feld: string, nach: number) => {
    const von = spalten.findIndex((s) => s.feld.schluessel === feld);
    if (von < 0 || nach === von) return;
    const reihe = spalten.map((s) => s.feld.schluessel);
    reihe.splice(nach, 0, ...reihe.splice(von, 1));
    z.setzeKonfig({ spalten: [...reihe.flatMap((k) => spaltenKonfig.filter((s) => s.feld === k)), ...spaltenKonfig.filter((s) => !felderNachSchluessel.has(s.feld))] });
  };
  const aendereZeile = (zeile: Zeile, feld: Feld, wert: unknown) => {
    setSchreibFehler(null);
    // Listenfelder gehören zum Eintrag in der Liste, nicht zum Datensatz.
    if (feld.listeId && listeId) return listenFelder.mutateAsync({ listeId, datensatzId: zeile.id, felder: { [feld.schluessel]: wert } });
    return aendern.mutateAsync({ id: zeile.id, ...(feld.system ? { system: { [feld.schluessel]: wert } } : { eigene: { [feld.schluessel]: wert } }) });
  };
  const darfFeldSchreiben = (_zeile: Zeile, feld: Feld) => (feld.listeId ? darfListenfelder : darfSchreiben);
  const oeffneZeile = (zeile: Zeile) => onOeffnen(zeile.id, document.activeElement instanceof HTMLElement ? document.activeElement : null);
  // Namen sind Links auf den Datensatz; mit Detailbereich öffnet ein einfacher Klick ihn daneben, mit Strg/Cmd die volle Seite.
  const oeffneImDetail = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as HTMLElement).closest?.<HTMLAnchorElement>("a[href]");
    const treffer = link?.getAttribute("href")?.match(DETAIL_PFAD[objekt]);
    if (!treffer || link?.closest(".cw-detailbereich")) return;
    e.preventDefault();
    onOeffnen(treffer[1]!, link ?? null);
  };
  const ids = [...auswahl];
  const fuehreAus = (aktion: Massenaktion) => {
    setSchreibFehler(null);
    return massen.mutateAsync({ ids, aktion }).then((r) => {
      setErgebnis(r);
      setAuswahl(new Set());
    }).catch((e: unknown) => setSchreibFehler(e));
  };

  const ergebnisse = (
    <div aria-busy={seiten.isFetching} className="app-ergebnisse">
      {istBoard && z.bereit ? (
        boardFeld ? (
          <KontaktBoard
            key={`${objekt}|${listeId ?? ""}|${boardFeld.schluessel}`}
            objekt={objekt}
            basis={basis}
            feld={boardFeld}
            spalten={spalten}
            darfVerschieben={(k) => darfFeldSchreiben(k, boardFeld)}
            onVerschieben={(k, wert) => aendereZeile(k, boardFeld, wert)}
            beschriftung={`${beschriftung}: ${t.crm.darstellungBoard}`}
          />
        ) : (
          <Leer titel={t.crm.boardFeldHinweis} />
        )
      ) : gruppiert && z.bereit ? (
        <GruppierteTabelle
          key={`${objekt}|${listeId ?? ""}|${gruppeFeld.schluessel}`}
          objekt={objekt}
          basis={basis}
          gruppeFeld={gruppeFeld}
          spalten={spalten}
          sortierung={z.konfig.sortierung}
          onSortieren={sortiere}
          onBreite={breite}
          onVerschieben={verschiebe}
          auswahl={auswahl}
          onAuswahl={setAuswahl}
          darfSchreiben={darfFeldSchreiben}
          onAendern={aendereZeile}
          onOeffnen={oeffneZeile}
          beschriftung={beschriftung}
        />
      ) : seiten.isPending || !z.bereit ? (
        <div aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="app-skelett app-skelett--zeile" />
          ))}
        </div>
      ) : zeilen.length === 0 ? (
        <Leer titel={t.crm.keine} beschreibung={t.crm.keineBeschreibung} />
      ) : (
        <Datengitter
          key={`${objekt}|${listeId ?? ""}`}
          objekt={objekt}
          spalten={spalten}
          zeilen={zeilen}
          gesamt={gesamt}
          bezuege={bezuege}
          sortierung={z.konfig.sortierung}
          onSortieren={sortiere}
          onBreite={breite}
          onVerschieben={verschiebe}
          auswahl={auswahl}
          onAuswahl={setAuswahl}
          darfSchreiben={darfFeldSchreiben}
          onAendern={aendereZeile}
          ladeMehr={() => void seiten.fetchNextPage()}
          laedtMehr={seiten.isFetchingNextPage}
          beschriftung={beschriftung}
          onOeffnen={oeffneZeile}
        />
      )}
    </div>
  );

  return (
    <>
      <FehlerHinweis fehler={(schreibFehler ?? aendern.error ?? seiten.error) as Error | null} />
      {auswahl.size > 0 ? (
        <Massenleiste
          objekt={objekt}
          anzahl={auswahl.size}
          felder={z.felder}
          listen={listen.filter((l) => l.id !== listeId)}
          inListe={Boolean(listeId)}
          darfSchreiben={darfSchreiben}
          laeuft={massen.isPending}
          ergebnis={ergebnis}
          onAktion={fuehreAus}
          onEntfernen={() =>
            listenEintraege.mutateAsync({ datensatzIds: ids, entfernen: true }).then(() => {
              setAuswahl(new Set());
            })
          }
          onLeeren={() => setAuswahl(new Set())}
        />
      ) : ergebnis ? (
        <p role="status" className="app-leer-text">
          {ergebnis.fehler.length ? t.crm.massenTeilweise(ergebnis.erfolgreich, ergebnis.fehler.length, [...new Set(ergebnis.fehler.map((f) => (t.fehler as Record<string, string>)[f.code] ?? f.code))].join("; ")) : t.crm.massenErfolg(ergebnis.erfolgreich)}
        </p>
      ) : null}
      {detail ? (
        <div className={detailId ? "app-crm__mit-detail" : undefined} onClickCapture={oeffneImDetail}>
          {ergebnisse}
          {detailId ? detail(zeilen.find((zeile) => zeile.id === detailId), bezuege) : null}
        </div>
      ) : (
        ergebnisse
      )}
    </>
  );
}
