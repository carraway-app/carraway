import { Fragment, lazy, Suspense, useEffect, useRef, useState, type Key, type MouseEvent, type ReactNode, useLayoutEffect } from "react";
import { DotsThreeIcon } from "../icons";
import type { MenueEintrag } from "./Menue";

// Das Zeilenmenü lädt erst, wenn eine Tabelle es braucht (nicht jede Seite hat eines).
const Menue = lazy(() => import("./Menue").then((m) => ({ default: m.Menue })));
import { klassen } from "../hilfen";
import { useUiTexte } from "../sprache";

export type Sortierrichtung = "auf" | "ab";

export interface TabelleSpalte<T> {
  schluessel: string;
  kopf: ReactNode;
  zelle: (zeile: T) => ReactNode;
  /** Rechtsbündig in Mono mit festen Ziffernbreiten. */
  zahl?: boolean;
  /** Kennzeichnet die Zellen dieser Spalte als Zeilenüberschriften. */
  zeilenkopf?: boolean;
  /**
   * Die Zelle enthält das eine Ziel der Zeile (Link oder Knopf): Ein Klick auf die Zeile löst es aus. Knöpfe, Felder, Links, Menüs und
   * markierter Text bleiben davon unberührt; Tastatur und Screenreader nutzen das Ziel selbst.
   */
  zeilenZiel?: boolean;
  /** Macht die Kopfzelle zum Knopf (braucht `onSortieren` an der Tabelle). */
  sortierbar?: boolean;
  /** Zusätzliche Klasse für Kopf- und Datenzellen dieser Spalte. */
  className?: string;
  /**
   * Erlaubt Umbruch bei 16 bis 32 Zeichen Breite. Mit `"vorschau"` (oder `true`) steht der vollständige Freitext
   * im Hinweis zur zweizeiligen Vorschau. Mit `"voll"` wächst die Zeile mit ihrem Inhalt.
   * Ohne Angabe bleibt jede Zelle einzeilig; die Tabelle wird dann breiter und scrollt waagerecht.
   */
  umbruch?: boolean | "vorschau" | "voll";
}

export interface TabelleProps<T> {
  /** Name der Tabelle für Screenreader. */
  beschriftung: string;
  spalten: TabelleSpalte<T>[];
  zeilen: T[];
  zeilenSchluessel: (zeile: T) => Key;
  ausgewaehlt?: (zeile: T) => boolean;
  sortierung?: { schluessel: string; richtung: Sortierrichtung };
  onSortieren?: (schluessel: string) => void;
  className?: string;
  /** Kompakte Zeilenhöhe und kleinerer horizontaler Abstand der Zellen. */
  dicht?: boolean;
  /** Zeigt Platzhalterzeilen statt der Daten. */
  laedt?: boolean;
  /** Leerer Zustand, wenn es keine Zeilen gibt (zum Beispiel `<Leer … />`). Ohne Angabe bleibt die Tabelle leer. */
  leer?: ReactNode;
  /** Aktionen je Zeile als Menü am Zeilenende; eine leere Liste blendet das Menü der Zeile aus. */
  aktionen?: (zeile: T) => MenueEintrag[];
  /** Name der Spalte mit dem Zeilenmenü (nur für Screenreader). */
  aktionenKopf?: string;
  /** Name des Zeilenmenüs je Zeile für Screenreader (zum Beispiel „Aktionen für Berta Beispiel“); ohne Angabe „Weitere Aktionen“. */
  aktionenName?: (zeile: T) => string;
  /** Der Kopf bleibt stehen, die Tabelle scrollt ab dieser Zeilenzahl in sich (Standard 14). */
  langAb?: number;
  /**
   * Summenzeile unter den Daten (`<tfoot>`): je Spaltenschlüssel der Inhalt der Zelle. Die erste Spalte wird zur Zeilenkopfzelle
   * (`<th scope="row">`), `zahl`-Spalten stehen rechtsbündig. Ohne Zeilen oder beim Laden entfällt sie.
   */
  fusszeile?: Record<string, ReactNode>;
  /**
   * Anzahl der Spalten links, die beim waagerechten Scrollen stehen bleiben (Standard 1: die Namensspalte; 0 schaltet ab;
   * 2, wenn die erste Spalte eine Auswahlbox ist; mehr als 2 wird auf 2 begrenzt).
   */
  festeSpalten?: number;
  /**
   * Gruppenzeilen: Vor der ersten Zeile jeder Gruppe steht eine Zeile mit dem Titel der Gruppe über alle Spalten. Gruppiert
   * werden aufeinanderfolgende Zeilen mit gleichem Schlüssel; die Reihenfolge bestimmt der Aufrufer. Mit `zwischensumme`
   * folgt jeder Gruppe eine getönte Zwischensummenzeile (je Spaltenschlüssel der Inhalt der Zelle).
   */
  /**
   * Liste statt Zahlentabelle: In schmalen Fenstern wird jede Zeile zur Karte, jeder Wert steht mit dem Namen seiner Spalte (Entscheidung 573).
   * Die Zellen tragen dazu ausdrückliche Rollen, damit die Tabellensemantik trotz geänderter Darstellung erhalten bleibt.
   */
  karten?: boolean;
  gruppen?: {
    schluessel: (zeile: T) => string;
    titel: (schluessel: string) => ReactNode;
    zwischensumme?: (schluessel: string) => Record<string, ReactNode> | null;
  };
}

function zellInhalt(inhalt: ReactNode, umbruch: TabelleSpalte<unknown>["umbruch"]) {
  if (!umbruch || inhalt == null || typeof inhalt === "boolean") return inhalt;
  if (umbruch === "voll") return <div className="cw-tabelle__inhalt">{inhalt}</div>;
  return (
    <div
      className="cw-tabelle__vorschau"
      ref={(el) => {
        if (el) el.title = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
      }}
    >
      {inhalt}
    </div>
  );
}

const BEDIENBAR = "a, button, input, select, textarea, label, summary, [role=button], [role=menuitem], [role=menu], [role=dialog]";

function zeileOeffnen(e: MouseEvent<HTMLTableRowElement>) {
  const getroffen = e.target as Element;
  // Ein Menü liegt außerhalb der Tabelle; seine Klicks steigen trotzdem durch die Komponenten bis zur Zeile auf.
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (!e.currentTarget.contains(getroffen) || getroffen.closest(BEDIENBAR)) return;
  if (window.getSelection()?.toString()) return;
  e.currentTarget.querySelector<HTMLElement>("[data-zeilenziel] a[href], [data-zeilenziel] button")?.click();
}

export function Tabelle<T>({ beschriftung, spalten, zeilen, zeilenSchluessel, ausgewaehlt, sortierung, onSortieren, className, dicht, laedt, leer, aktionen, aktionenKopf, aktionenName, langAb = 14, fusszeile, festeSpalten = 1, karten, gruppen }: TabelleProps<T>) {
  const t = useUiTexte();
  const spaltenzahl = spalten.length + (aktionen ? 1 : 0);
  const mitZiel = spalten.some((s) => s.zeilenZiel);
  const fest = Math.max(0, Math.min(2, Math.floor(festeSpalten), spalten.length));
  // Breite Tabellen scrollen waagerecht in ihrem eigenen Rahmen; eine Kante zeigt, dass links oder rechts noch Spalten folgen.
  const huelle = useRef<HTMLDivElement>(null);
  const [kanten, setKanten] = useState({ links: false, rechts: false });
  // Heißt schon der umgebende Bereich wie die Tabelle, ist der Rahmen eine Gruppe: sonst trügen zwei Bereiche denselben Namen.
  const [inGleichnamigem, setInGleichnamigem] = useState(false);
  useLayoutEffect(() => {
    const aussen = huelle.current?.parentElement?.closest("section, [role=region]");
    const titel = aussen?.getAttribute("aria-labelledby");
    const name = aussen?.getAttribute("aria-label") ?? (titel ? document.getElementById(titel)?.textContent : null);
    setInGleichnamigem(name === beschriftung);
  }, [beschriftung]);
  useEffect(() => {
    const el = huelle.current;
    if (!el) return;
    const pruefe = () => {
      const links = el.scrollLeft > 1;
      const rechts = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setKanten((alt) => (alt.links === links && alt.rechts === rechts ? alt : { links, rechts }));
    };
    pruefe();
    el.addEventListener("scroll", pruefe, { passive: true });
    const beobachter = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(pruefe);
    beobachter?.observe(el);
    if (el.firstElementChild) beobachter?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", pruefe);
      beobachter?.disconnect();
    };
  }, []);
  const zellKlasse = (s: TabelleSpalte<T>, i: number) =>
    klassen(s.zahl && "cw-zahl", s.umbruch && "cw-tabelle__umbruch", i < fest && "cw-fest", i < fest && i === fest - 1 && "cw-fest--kante", i === 1 && fest === 2 && "cw-fest--zweite", s.className) || undefined;
  // Summenzeile (Ergebnis unter der Tabelle) und Zwischensumme einer Gruppe teilen den Aufbau: erste Zelle als Zeilenkopf.
  const summenZellen = (werte: Record<string, ReactNode>) => (
    <>
      {spalten.map((s, i) =>
        i === 0 ? (
          <th key={s.schluessel} scope="row" className={zellKlasse(s, i)}>
            {zellInhalt(werte[s.schluessel], s.umbruch)}
          </th>
        ) : (
          <td key={s.schluessel} className={zellKlasse(s, i)}>
            {zellInhalt(werte[s.schluessel], s.umbruch)}
          </td>
        ),
      )}
      {aktionen ? <td className="cw-tabelle__aktion" /> : null}
    </>
  );
  return (
    <div className="cw-tabelle-rahmen" data-fest={fest > 0 || undefined} data-links={kanten.links || undefined} data-rechts={kanten.rechts || undefined}>
    <div ref={huelle} className={klassen("cw-tabelle-huelle", zeilen.length > langAb && "cw-tabelle-huelle--lang")} role={inGleichnamigem ? "group" : "region"} aria-label={beschriftung} tabIndex={0}>
      <table role={karten ? "table" : undefined} className={klassen("cw-tabelle", fest === 2 && "cw-tabelle--fest-2", dicht && "cw-tabelle--dicht", karten && "cw-tabelle--karten", className)} aria-label={beschriftung} aria-busy={laedt ? true : undefined}>
        <thead>
          <tr>
            {spalten.map((s, i) => {
              const aktiv = sortierung?.schluessel === s.schluessel;
              const ariaSort = aktiv ? (sortierung.richtung === "auf" ? "ascending" : "descending") : undefined;
              const knopf = s.sortierbar && onSortieren;
              return (
                <th key={s.schluessel} scope="col" aria-sort={ariaSort} className={zellKlasse(s, i)}>
                  {knopf ? (
                    <button
                      type="button"
                      className="cw-tabelle__sortierung"
                      aria-label={t.sortierenNach(typeof s.kopf === "string" ? s.kopf : s.schluessel)}
                      onClick={() => onSortieren(s.schluessel)}
                    >
                      {s.kopf}
                      {aktiv ? <span aria-hidden="true">{sortierung.richtung === "auf" ? "▲" : "▼"}</span> : null}
                    </button>
                  ) : (
                    <>
                      {s.kopf}
                      {aktiv ? <span aria-hidden="true"> {sortierung.richtung === "auf" ? "▲" : "▼"}</span> : null}
                    </>
                  )}
                </th>
              );
            })}
            {aktionen ? (
              <th scope="col" className="cw-tabelle__aktion">
                <span className="cw-nur-lesen">{aktionenKopf ?? t.weitereAktionen}</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody role={karten ? "rowgroup" : undefined}>
          {laedt
            ? [0, 1, 2].map((i) => (
                <tr key={i} className="cw-tabelle__laden">
                  <td colSpan={spaltenzahl}>
                    <span className="cw-skelett" aria-hidden="true" />
                  </td>
                </tr>
              ))
            : null}
          {!laedt && zeilen.length === 0 && leer ? (
            <tr className="cw-tabelle__leer">
              <td colSpan={spaltenzahl}>{leer}</td>
            </tr>
          ) : null}
          {laedt
            ? null
            : zeilen.map((z, nr) => {
                const eintraege = aktionen?.(z) ?? [];
                const gruppe = gruppen?.schluessel(z);
                const neueGruppe = gruppen && (nr === 0 || gruppen.schluessel(zeilen[nr - 1] as T) !== gruppe);
                const letzteDerGruppe = gruppen && (nr === zeilen.length - 1 || gruppen.schluessel(zeilen[nr + 1] as T) !== gruppe);
                const zwischensumme = letzteDerGruppe && gruppe !== undefined ? gruppen.zwischensumme?.(gruppe) : null;
                return (
                  <Fragment key={zeilenSchluessel(z)}>
                  {neueGruppe && gruppe !== undefined ? (
                    <tr className="cw-tabelle__gruppe">
                      <th scope="colgroup" colSpan={spaltenzahl}>{gruppen.titel(gruppe)}</th>
                    </tr>
                  ) : null}
                  <tr role={karten ? "row" : undefined} aria-current={ausgewaehlt?.(z) ? "true" : undefined} onClick={mitZiel ? zeileOeffnen : undefined} className={mitZiel ? "cw-tabelle__mit-ziel" : undefined}>
                    {spalten.map((s, i) => {
                      const Zelle = s.zeilenkopf ? "th" : "td";
                      return <Zelle key={s.schluessel} className={zellKlasse(s, i)} scope={s.zeilenkopf ? "row" : undefined}
                        data-zeilenziel={s.zeilenZiel || undefined}
                        role={karten ? (s.zeilenkopf ? "rowheader" : "cell") : undefined} data-kopf={karten && typeof s.kopf === "string" ? s.kopf : undefined}>
                        {zellInhalt(s.zelle(z), s.umbruch)}
                      </Zelle>;
                    })}
                    {aktionen ? (
                      <td className="cw-tabelle__aktion" role={karten ? "cell" : undefined}>
                        {eintraege.length > 0 ? (
                          <Suspense fallback={null}>
                            <Menue portal aria-label={aktionenName?.(z) ?? t.weitereAktionen} ausloeser={<DotsThreeIcon />} eintraege={eintraege} />
                          </Suspense>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                  {zwischensumme ? <tr className="cw-tabelle__zwischensumme">{summenZellen(zwischensumme)}</tr> : null}
                  </Fragment>
                );
              })}
        </tbody>
        {fusszeile && !laedt && zeilen.length > 0 ? (
          <tfoot>
            <tr>{summenZellen(fusszeile)}</tr>
          </tfoot>
        ) : null}
      </table>
    </div>
    </div>
  );
}
