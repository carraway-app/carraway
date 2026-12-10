import { lazy, Suspense, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useParams, useRouter, useRouterState, useSearch, type NavigateOptions } from "@tanstack/react-router";
import { ListIcon, MagnifyingGlassIcon, type NavGruppe } from "@carraway/ui";
import { KontextLeisteKontext, type ObjektKontext } from "./kontextLeiste";
import { rundenListe } from "../api/abfragen";
import { fondsListe } from "../api/abfragen-kern";
import { Seitenleiste } from "./Seitenleiste";
import { brotkruemel, fondsNavigation, globaleNavigation, leistenZiele, type Kontext, type NavGruppeDefinition } from "./navigation";
import { WiedervorlagenZaehler } from "./WiedervorlagenZaehler";
import { useRechte } from "../lib/rechte";
import { Umgebungsbanner } from "./Umgebungsbanner";
import { useT } from "../i18n";
import { wirksamerFonds } from "../lib/fonds";
import { ladeNavZustand, speichereNavZustand, type NavZustand } from "../zustand";
import { SuchDialogRahmen, bereiteSuchDialogVor } from "./SuchDialogRahmen";

// Das Thema der Person kommt vom Server, sobald die Anmeldung steht; der Abgleich lädt nach dem ersten Zeichnen (Budget des Anfangsumfangs).
const ThemaAbgleich = lazy(() => import("./ThemaAbgleich"));

/** `true`, solange das Fenster schmal ist (bis 807 px): Dann ist die Seitenleiste ein Menü über dem Inhalt. */
function useSchmalesFenster(): boolean {
  const abfrage = "(max-width: 807px)";
  const [schmal, setSchmal] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(abfrage).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(abfrage);
    const aendern = () => setSchmal(m.matches);
    m.addEventListener("change", aendern);
    return () => m.removeEventListener("change", aendern);
  }, []);
  return schmal;
}

/**
 * Rahmen der Anwendung: Seitenleiste im Kontext (global, Fonds oder Objekt) mit Rückweg und Umschalter, Navigation und Konto; Kopfzeile mit
 * Pfad und Suche; Inhalt. Detailseiten melden ihren Objektkontext über `useObjektKontext` an.
 */
export function AnwendungsHuelle() {
  const t = useT();
  const { ich, darf } = useRechte();
  const router = useRouter();
  const pfad = useRouterState({ select: (s) => s.location.pathname });
  const fondsRoute = useRouterState({ select: (s) => s.matches.at(-1)?.routeId });
  const fondsAusDetail = useRouterState({
    select: (s) => {
      const match = s.matches.at(-1);
      switch (match?.routeId) {
        case "/investments/$id":
        case "/reports/$id":
        case "/vouchers/$id":
        case "/interest-runs/$id":
        case "/filings/$id":
          return match.loaderData?.fondsId;
        default:
          return undefined;
      }
    },
  });
  const { fundId: fondsAusPfad } = useParams({ strict: false }) as { fundId?: string };
  const roh = useSearch({ strict: false }) as { fondsId?: unknown; tab?: string };
  const [objekt, setObjekt] = useState<ObjektKontext | null>(null);
  const fondsAusSuche = typeof roh.fondsId === "string" ? roh.fondsId : undefined;
  // Listen halten die Fondswahl in der URL. Von einem Detail führt der Wechsel zur zugehörigen Liste.
  const fondsSeite = fondsRoute === "/reports/$id" ? "/reports"
    : fondsRoute === "/interest-runs/$id" ? "/interest-runs"
    : fondsRoute === "/vouchers/$id" ? "/vouchers"
    : (["/funds", "/reports", "/reports/templates", "/interest-runs", "/vouchers", "/accounting", "/decision-proposals"] as const).find((seite) => seite === fondsRoute);

  const menueAusloeser = useRef<HTMLButtonElement>(null);
  const [mobilOffen, setMobilOffen] = useState(false);
  const [sucheOffen, setSucheOffen] = useState(false);
  const queryClient = useQueryClient();
  const nutzerId = ich?.id ?? "";
  const bereiteSucheVor = useCallback(() => {
    if (nutzerId) bereiteSuchDialogVor(queryClient, nutzerId);
  }, [queryClient, nutzerId]);

  useEffect(() => {
    if (!nutzerId) return;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(bereiteSucheVor, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(bereiteSucheVor, 250);
    return () => window.clearTimeout(id);
  }, [bereiteSucheVor, nutzerId]);

  const schliesseSuche = useCallback(() => setSucheOffen(false), []);
  // Tastenkürzel: Strg+K oder Cmd+K öffnet die Suche, von überall.
  useEffect(() => {
    const beiTaste = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMobilOffen(false);
        setSucheOffen(true);
      }
    };
    document.addEventListener("keydown", beiTaste);
    return () => document.removeEventListener("keydown", beiTaste);
  }, []);

  const fonds = useQuery(fondsListe());
  // Im Fondsbereich steht die ID im Pfad, bei Listen in der Suche.
  const aktuellerFonds = fondsAusPfad ?? fondsAusDetail ?? wirksamerFonds(fonds.data ?? [], fondsSeite ? fondsAusSuche : undefined)?.id;

  function fondsZiel(id: string | undefined): NavigateOptions {
    if (fondsSeite) return { to: fondsSeite, search: { fondsId: id, ...(fondsSeite === "/funds" ? { tab: roh.tab } : {}) } };
    if (!id) return { to: "/" };
    const stammdaten: NavigateOptions = { to: "/funds", search: { fondsId: id } };
    if (fondsRoute === "/filings/$id" || fondsRoute === "/funds/$fundId/filings") {
      return darf("betrachter", id, "meldewesen") ? { to: "/funds/$fundId/filings", params: { fundId: id }, search: {} } : stammdaten;
    }
    if (fondsRoute === "/funds/$fundId/journal") {
      return darf("betrachter", id, "finanzen") ? { to: fondsRoute, params: { fundId: id }, search: {} } : stammdaten;
    }
    if (!darf("betrachter", id, "portfolio")) return stammdaten;
    if (fondsAusPfad && fondsRoute !== "__root__" && fondsRoute?.startsWith("/funds/$fundId")) {
      return { to: fondsRoute === "/funds/$fundId/" ? "/funds/$fundId" : fondsRoute, params: { fundId: id }, search: {} };
    }
    return { to: "/funds/$fundId", params: { fundId: id }, search: {} };
  }

  function linkAn(ziel: NavigateOptions) {
    return {
      href: router.buildLocation(ziel).href,
      onClick: (e: MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        setMobilOffen(false);
        void router.navigate(ziel);
      },
      onVorladen: () => void router.preloadRoute(ziel).catch(() => {}),
    };
  }

  // Zustand der Seitenleiste je Person; auf schmalen Fenstern ist sie ein Menü und nie schmal.
  const [nav, setNav] = useState<NavZustand>(() => ladeNavZustand(nutzerId));
  const aendereNav = (neu: NavZustand) => {
    setNav(neu);
    speichereNavZustand(nutzerId, neu);
  };
  const schmalesFenster = useSchmalesFenster();
  const schliesseMobil = useCallback(() => setMobilOffen(false), []);
  // Jede Navigation schließt das Menü.
  useEffect(() => {
    setMobilOffen(false);
  }, [pfad, fondsAusSuche, schmalesFenster]);

  // Kontext der Leiste: eine Detailseite meldet ihr Objekt an; sonst der Fonds, solange einer im Kontext ist (Fondsseiten, Finanzbereiche,
  // Fondsverwaltung mit gewähltem Fonds); sonst global.
  const ort = { pfad, tab: roh.tab };
  const fondsImKontext = fondsAusPfad ?? fondsAusDetail ?? (fondsSeite && (fondsSeite !== "/funds" || fondsAusSuche) && fondsSeite !== "/decision-proposals" ? aktuellerFonds : undefined);
  const kontextFonds = (fonds.data ?? []).find((f) => f.id === fondsImKontext);
  const freigaben = useQuery({ ...rundenListe(kontextFonds?.id ?? ""),
    enabled: Boolean(!objekt && kontextFonds && darf("freigeber", kontextFonds.id, "portfolio")), refetchInterval: 60_000 });
  const wartend = freigaben.data?.pendingValuations ?? [];
  const kontext: Kontext = objekt
    ? { art: "objekt", ...objekt, gruppen: objekt.aktivId === undefined ? objekt.gruppen : objekt.gruppen.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, aktiv: () => i.id === objekt.aktivId })) })) }
    : kontextFonds
      ? {
          art: "fonds",
          zurueck: { label: t.nav.alleBereiche, ziel: { to: "/funds", search: {} } },
          kopf: {
            titel: kontextFonds.name,
            untertitel: [t.nav.fonds, kontextFonds.vintage, kontextFonds.waehrung].filter(Boolean).join(" · "),
            umschalter: { label: t.nav.fondsWaehlen, aktuell: kontextFonds.id, optionen: (fonds.data ?? []).map((f) => ({ id: f.id, label: f.name, ziel: fondsZiel(f.id) })) },
          },
          gruppen: fondsNavigation(t, ich, kontextFonds.id, darf("betrachter", kontextFonds.id, "portfolio"), wartend.length, wartend[0]?.asOfDate),
          pfad: [{ label: t.nav.fonds, ziel: { to: "/funds", search: {} } }, { label: kontextFonds.name, ziel: darf("betrachter", kontextFonds.id, "portfolio") ? { to: "/funds/$fundId", params: { fundId: kontextFonds.id }, search: {} } : { to: "/funds", search: { fondsId: kontextFonds.id } } }],
        }
      : { art: "global", gruppen: globaleNavigation(t, ich), pfad: [] };
  const zuNav = (definitionen: NavGruppeDefinition[]): NavGruppe[] =>
    definitionen.map((g) => ({
      id: g.id,
      label: g.label,
      items: g.items.map((i) => ({ id: i.id, label: i.label, icon: i.icon, aktiv: i.aktiv(ort), zaehler: i.zaehler, status: i.status, ...linkAn(i.ziel) })),
    }));
  const gruppen = zuNav(kontext.gruppen);
  const krumen = brotkruemel(t, ort, kontext);
  const kopfDerLeiste = kontext.kopf
    ? {
        titel: kontext.kopf.titel,
        untertitel: kontext.kopf.untertitel,
        titelSprache: kontext.kopf.titelSprache,
        umschalter: kontext.kopf.umschalter
          ? { label: kontext.kopf.umschalter.label, optionen: kontext.kopf.umschalter.optionen.map((o) => ({ id: o.id, label: o.label, aktiv: o.id === kontext.kopf?.umschalter?.aktuell, ...linkAn(o.ziel) })) }
          : undefined,
      }
    : undefined;
  const zurueck = kontext.zurueck ? { label: kontext.zurueck.label, ...linkAn(kontext.zurueck.ziel) } : undefined;

  return (
    <KontextLeisteKontext.Provider value={setObjekt}>
    <Umgebungsbanner />
    <div className="app">
      <a className="app-sprung" href="#inhalt" inert={mobilOffen}>
        {t.uebersprungLink}
      </a>
      <Seitenleiste
        gruppen={gruppen}
        schmal={nav.schmal && !schmalesFenster}
        onSchmal={(schmal) => aendereNav({ ...nav, schmal })}
        eingeklappt={nav.eingeklappt}
        onGruppe={(id, zu) => aendereNav({ ...nav, eingeklappt: zu ? [...nav.eingeklappt.filter((g) => g !== id), id] : nav.eingeklappt.filter((g) => g !== id) })}
        kontextArt={kontext.art}
        kopf={kopfDerLeiste}
        zurueck={zurueck}
        mobilAusloeser={menueAusloeser}
        mobilOffen={mobilOffen}
        onMobilSchliessen={schliesseMobil}
      />
      <div className="app-haupt" inert={mobilOffen}>
        <header className="app-kopf app-kopf--mit-suche" aria-label={t.kopf.beschriftung}>
          <div className="app-kopf__gruppe">
            <button
              type="button"
              ref={menueAusloeser}
              className="app-menueknopf"
              aria-label={t.nav.menueOeffnen}
              aria-expanded={mobilOffen}
              aria-controls="app-seitenleiste"
              onClick={() => setMobilOffen(true)}
            >
              <ListIcon />
            </button>
            {krumen.length > 0 ? (
              <nav aria-label={t.nav.pfad}>
                <ol className="app-pfad">
                  {krumen.map((k, i) => (
                    <li
                      key={`${i}-${k.label}`}
                      aria-current={i === krumen.length - 1 ? "page" : undefined}
                      title={i === krumen.length - 1 ? k.label : undefined}
                    >
                      {k.ziel ? (
                        <a href={linkAn(k.ziel).href} onClick={linkAn(k.ziel).onClick} className="app-pfad__link">
                          {k.label}
                        </a>
                      ) : (
                        <span>{k.label}</span>
                      )}
                    </li>
                  ))}
                </ol>
              </nav>
            ) : null}
          </div>
          <button
            type="button"
            className="app-kopfsuche"
            aria-haspopup="dialog"
            aria-expanded={sucheOffen}
            aria-keyshortcuts="Control+K Meta+K"
            onFocus={bereiteSucheVor}
            onPointerEnter={bereiteSucheVor}
            onClick={() => setSucheOffen(true)}
          >
            <MagnifyingGlassIcon />
            <span>{t.suche.platzhalter}</span>
            <kbd>{/Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘ K" : t.suche.kuerzel}</kbd>
          </button>
          <div className="app-kopf__gruppe">
            {darf("betrachter", null, "kontakte") && <WiedervorlagenZaehler />}
          </div>
        </header>
        <main id="inhalt" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
    {sucheOffen ? (
      <SuchDialogRahmen onSchliessen={schliesseSuche} orte={[...leistenZiele(kontext), ...(kontext.art === "global" ? [] : leistenZiele({ art: "global", gruppen: globaleNavigation(t, ich), pfad: [] }))]} />
    ) : null}
    {ich ? (
      <Suspense fallback={null}>
        <ThemaAbgleich />
      </Suspense>
    ) : null}
    </KontextLeisteKontext.Provider>
  );
}
