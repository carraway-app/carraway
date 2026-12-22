import "./Arbeit.css";
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Button, FilterChips, Leer, Seitenkopf, formatDatum } from "@carraway/ui";
import { heuteListe, type HeuteAbschnitt } from "../api/heute";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { useRechte } from "../lib/rechte";
import { useSprache, useT } from "../i18n";
import { AUFGABENARTEN, FREIGABEARTEN, vorgaenge, type Vorgang } from "../lib/heute";

// Die Einrichtungsliste ist nur für globale Verwalter da und lädt mit ihnen (Heimat der Liste ist Heute, die Seitenleiste zeigt nur den Stand).
const EinrichtungKarte = lazy(() => import("../komponenten/Einrichtungsliste").then((m) => ({ default: m.EinrichtungKarte })));
// Die Ansichten laden erst mit dem gewählten Vorgang: Heute ist die Startseite.
const HeuteDetail = lazy(() => import("../komponenten/HeuteDetail"));

const route = getRouteApi("/today");

const BREIT = "(min-width: 1100px)";
const medium = () => (typeof window.matchMedia === "function" ? window.matchMedia(BREIT) : null);
/** Ab 1100 px stehen Liste und Vorgang nebeneinander. */
const useBreit = () => useSyncExternalStore(
  (melde) => { const m = medium(); m?.addEventListener("change", melde); return () => m?.removeEventListener("change", melde); },
  () => medium()?.matches ?? true,
);

function Eintrag({ v, gewaehlt, onWahl }: { v: Vorgang; gewaehlt: boolean; onWahl: () => void }) {
  const t = useT().arbeit.heute;
  const sprache = useSprache();
  return (
    <li>
      <Button variante="ruhig" className="app-eingang__eintrag" aria-current={gewaehlt ? "true" : undefined} data-eintrag={v.schluessel} onClick={onWahl}>
        <span className="app-eingang__art">{t.art[v.quelle]}</span>
        <span className={v.zeile.overdue ? "app-eingang__datum app-eingang__datum--faellig" : "app-eingang__datum"}>
          {v.zeile.overdue && v.zeile.date ? t.ueberfaelligSeit(formatDatum(v.zeile.date.slice(0, 10), sprache)) : v.datum}
        </span>
        <span className="app-heute__titel">{v.titel}</span>
        {v.angabe ? <span className="app-heute__zusatz">{v.angabe}</span> : null}
      </Button>
    </li>
  );
}

function Termine({ a }: { a: HeuteAbschnitt }) {
  const t = useT().arbeit.heute;
  const sprache = useSprache();
  return (
    <section className="app-karte app-heute__abschnitt" aria-labelledby="heute-termine">
      <h2 id="heute-termine" className="cw-t-untertitel app-karte__titel">{t.quellen.appointments}</h2>
      <ul className="app-heute__liste">
        {a.rows.map((z) => (
          <li key={z.id} className="app-heute__zeile">
            <div className="app-heute__text"><Link to={z.path} className="app-heute__titel">{z.title}</Link>{z.detail ? <span className="app-heute__zusatz">{z.detail}</span> : null}</div>
            <time className="app-zahl" dateTime={z.date ?? undefined}>{z.date ? new Date(z.date).toLocaleString(sprache === "en" ? "en-GB" : "de-DE", { dateStyle: "medium", timeStyle: "short" }) : ""}</time>
          </li>
        ))}
      </ul>
      <p className="app-arbeit__hinweis">{t.nichtGezaehlt}</p>
    </section>
  );
}

/** Heute (Entscheidung 531): alle offenen Vorgänge der angemeldeten Person als Eingang; der gewählte Vorgang steht daneben. */
export function HeuteSeite() {
  const t = useT();
  const h = t.arbeit.heute;
  const sprache = useSprache();
  const { ich, hatBereich } = useRechte();
  const abfrage = useQuery(heuteListe());
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const breit = useBreit();
  const [meldung, setMeldung] = useState("");
  const liste = useRef<HTMLUListElement>(null);
  const alle = vorgaenge(abfrage.data?.sections ?? [], h, sprache);
  const filter = suche.auswahl;
  const sichtbar = alle.filter((v) => !filter || (filter === "approvals" ? FREIGABEARTEN : AUFGABENARTEN).has(v.quelle));
  const genannt = sichtbar.find((v) => v.schluessel === suche.eintrag);
  // Breit ist ohne Wahl der erste Eintrag offen; schmal zeigt die Liste, bis jemand wählt.
  const gewaehlt = genannt ?? (breit && !suche.eintrag ? sichtbar[0] : undefined);
  const gekuerzt = (abfrage.data?.sections ?? []).filter((a) => a.truncated);
  const termine = abfrage.data?.sections.find((a) => a.source === "appointments" && a.rows.length > 0);

  const waehle = (schluessel: string | undefined, ersetzen = true) =>
    void navigate({ search: (alt) => ({ ...alt, eintrag: schluessel }), replace: ersetzen });
  /** Nach dem Erledigen rückt der folgende Eintrag nach, am Ende der vorige. */
  const weiter = (v: Vorgang, text: string) => {
    const i = sichtbar.findIndex((x) => x.schluessel === v.schluessel);
    setMeldung(text);
    waehle((sichtbar[i + 1] ?? sichtbar[i - 1])?.schluessel);
  };

  // Pfeile wählen, solange der Fokus auf der Liste oder auf nichts Bestimmtem liegt; sonst rollen sie wie gewohnt.
  const lage = useRef({ sichtbar, gewaehlt });
  lage.current = { sichtbar, gewaehlt };
  useEffect(() => {
    if (!breit) return;
    const beiTaste = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const ziel = e.target as Node;
      if (ziel !== document.body && !liste.current?.contains(ziel)) return;
      if (document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")) return;
      const { sichtbar: s, gewaehlt: g } = lage.current;
      const i = s.findIndex((v) => v.schluessel === g?.schluessel);
      const neu = s[Math.min(s.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (!neu) return;
      e.preventDefault();
      setMeldung("");
      waehle(neu.schluessel);
      liste.current?.querySelector<HTMLElement>(`[data-eintrag="${neu.schluessel}"]`)?.focus();
    };
    window.addEventListener("keydown", beiTaste);
    return () => window.removeEventListener("keydown", beiTaste);
  });

  const anzahl = (menge: ReadonlySet<Vorgang["quelle"]>) => alle.filter((v) => menge.has(v.quelle)).length;
  return (
    <div className="app-seite">
      <Seitenkopf titel={h.titel} untertitel={h.untertitel} info={h.beschreibung} />
      <FehlerHinweis fehler={abfrage.error} />
      <p role="status" className="app-arbeit__hinweis">{meldung}</p>
      {abfrage.isPending ? <section className="app-karte" aria-busy="true" aria-label={h.laedt}><div className="app-skelett app-skelett--zeile" aria-hidden="true" /></section> : null}
      {abfrage.data && alle.length === 0 ? (
        <section className="app-karte">
          <Leer titel={h.leer} beschreibung={h.leerText} />
          <nav aria-label={h.einstiege} className="app-heute__einstiege">
            {hatBereich("portfolio") ? <Link to="/portfolio" search={{}}>{t.nav.dashboard}</Link> : null}
            <Link to="/funds" search={{}}>{t.nav.fonds}</Link>
            {hatBereich("kontakte") ? <Link to="/contacts">{t.nav.kontakte}</Link> : null}
            {hatBereich("dealflow") ? <Link to="/dealflow">{t.nav.dealflow}</Link> : null}
          </nav>
        </section>
      ) : null}
      {alle.length ? (
        <div className="app-eingang">
          <div className="app-karte app-eingang__liste">
            <FilterChips aria-label={h.filter.gruppe} wert={filter ?? "all"}
              onWechsel={(id) => { setMeldung(""); void navigate({ search: { ...(id === "approvals" || id === "tasks" ? { auswahl: id } : {}) }, replace: true }); }}
              chips={[
                { id: "all", label: `${h.filter.alles} ${alle.length}` },
                { id: "approvals", label: `${h.filter.freigaben} ${anzahl(FREIGABEARTEN)}` },
                { id: "tasks", label: `${h.filter.aufgaben} ${anzahl(AUFGABENARTEN)}` },
              ]} />
            <ul ref={liste} aria-label={h.liste}>
              {sichtbar.map((v) => <Eintrag key={v.schluessel} v={v} gewaehlt={v.schluessel === gewaehlt?.schluessel}
                onWahl={() => { setMeldung(""); waehle(v.schluessel, breit); }} />)}
            </ul>
            {sichtbar.length === 0 ? <p className="app-arbeit__hinweis">{h.filterLeer}</p> : null}
            {gekuerzt.length ? <p className="app-arbeit__hinweis">{h.gekuerzt}</p> : null}
          </div>
          {gewaehlt ? (
            <Suspense fallback={<Skelettzeilen anzahl={4} />}>
              <HeuteDetail key={gewaehlt.schluessel} vorgang={gewaehlt} dialog={!breit}
                position={h.position(sichtbar.findIndex((v) => v.schluessel === gewaehlt.schluessel) + 1, sichtbar.length)}
                onSchliessen={() => waehle(undefined)}
                onFertig={(e) => weiter(gewaehlt, e.meldung)} onWeiter={(e) => weiter(gewaehlt, e.meldung)} onErledigt={(m) => weiter(gewaehlt, m)} />
            </Suspense>
          ) : suche.eintrag && abfrage.data ? <p className="app-karte">{h.nichtMehrOffen}</p> : null}
        </div>
      ) : null}
      {termine ? <Termine a={termine} /> : null}
      {/* Die Einrichtung steht nach der fälligen Arbeit, damit die erste Bildschirmseite zeigt, was jetzt zu tun ist. */}
      {ich?.globalVerwalter ? <Suspense fallback={null}><EinrichtungKarte /></Suspense> : null}
    </div>
  );
}
