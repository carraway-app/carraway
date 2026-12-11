import { lazy, Suspense, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useParams, useRouter, useRouterState, useSearch, type NavigateOptions } from "@tanstack/react-router";
import { ListIcon, MagnifyingGlassIcon, type NavGruppe } from "@carraway/ui";
import { KontextLeisteKontext, KruemelKontext, type ObjektKontext, type SeitenKruemel } from "./kontextLeiste";
import { sicheresZiel } from "../api/anmeldung";
import { rundenListe } from "../api/abfragen";
import { fondsListe } from "../api/abfragen-kern";
import { dokumentDetail, kontextDesDokuments } from "../api/dokumente";
import { Seitenleiste } from "./Seitenleiste";
import { brotkruemel, type Brotkrume, hauptNavigation, leistenZiele, type Kontext, type NavGruppeDefinition } from "./navigation";
import { HeuteZaehler } from "./HeuteZaehler";
import { useRechte } from "../lib/rechte";
import { Umgebungsbanner } from "./Umgebungsbanner";
import { useT } from "../i18n";
import { umschalterZiel } from "../lib/fondsumschalter";
import { folgeSchritt, tasteFuer, tastenfolgenAn, zaehltFuerFolge } from "../lib/tastenfolgen";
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
        case "/companies/$organisationId":
        case "/reports/$id":
        case "/vouchers/$id":
        case "/interest-runs/$id":
        case "/filings/$id":
          return match.loaderData?.fondsId ?? undefined;
        default:
          return undefined;
      }
    },
  });
  const { fundId: fondsAusPfad } = useParams({ strict: false }) as { fundId?: string };
  const roh = useSearch({ strict: false }) as { fondsId?: unknown; tab?: string; herkunft?: unknown; stand?: string; seite?: unknown };
  // Ein Fondsdokument steht im Kontext seines Fonds: dieselbe Abfrage wie die Seite (geteilter Cache), der Fonds aus ihrer Verknüpfung.
  const dokumentId = useRouterState({ select: (s) => { const m = s.matches.at(-1); return m?.routeId === "/documents/$id" ? (m.params as { id: string }).id : undefined; } });
  const dokument = useQuery({ ...dokumentDetail(dokumentId ?? "", roh.stand), enabled: Boolean(dokumentId) });
  const dokumentKontext = dokumentId ? kontextDesDokuments(dokument.data) : undefined;
  const fondsDesDokuments = dokumentKontext?.typ === "fonds" ? dokumentKontext.id : undefined;
  const [objekt, setObjekt] = useState<ObjektKontext | null>(null);
  const [seitenKruemel, setSeitenKruemel] = useState<SeitenKruemel | null>(null);
  const fondsAusSuche = typeof roh.fondsId === "string" ? roh.fondsId : undefined;
  // Listen, die den Fonds als Filter in der Adresse halten (Unternehmen, Beschlussvorlagen), stehen mit ihm im Zustand dieses Fonds.
  const fondsDerListe = fondsRoute === "/companies" || fondsRoute === "/decision-proposals" ? fondsAusSuche : undefined;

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
  const ort = { pfad, tab: roh.tab, seite: pfad === "/funds" && typeof roh.seite === "string" ? roh.seite : undefined };
  const fondsImKontext = fondsAusPfad ?? fondsAusDetail ?? fondsDesDokuments ?? fondsDerListe;
  const kontextFonds = (fonds.data ?? []).find((f) => f.id === fondsImKontext);
  const freigaben = useQuery({ ...rundenListe(kontextFonds?.id ?? ""),
    enabled: Boolean(!objekt && kontextFonds && darf("freigeber", kontextFonds.id, "portfolio")), refetchInterval: 60_000 });
  const wartend = freigaben.data?.pendingValuations ?? [];
  const kontext: Kontext = objekt
    ? { art: "objekt", ...objekt, gruppen: objekt.aktivId === undefined ? objekt.gruppen : objekt.gruppen.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, aktiv: () => i.id === objekt.aktivId })) })) }
    : { art: kontextFonds ? "fonds" : "global", gruppen: hauptNavigation(t, ich, kontextFonds?.id ?? null, wartend.length, wartend[0]?.asOfDate), pfad: [], suchVorsilbe: kontextFonds?.name };
  // Fonds-Umschalter oben in der Leiste (Entscheidung 530): „Alle Fonds“ oder ein Fonds; das Ziel ist dieselbe Sache im anderen Zustand.
  const umschalterOrt = { routeId: fondsRoute, search: roh as Record<string, unknown> };
  const fondsUmschalter = kontext.art === "objekt" ? undefined : {
    label: t.nav.fondsWaehlen,
    aktuell: kontextFonds?.name ?? t.nav.alleFonds,
    optionen: [
      { id: "", label: t.nav.alleFonds, aktiv: !kontextFonds, ...linkAn(umschalterZiel(umschalterOrt, null, darf)) },
      ...(fonds.data ?? []).map((f) => ({ id: f.id, label: f.name, aktiv: f.id === kontextFonds?.id, ...linkAn(umschalterZiel(umschalterOrt, f.id, darf)) })),
    ],
  };
  // Tastenfolgen „g“ und Buchstabe (lib/tastenfolgen.ts): Ziele der Hauptnavigation im aktuellen Zustand, auch aus einem Objekt heraus.
  const sprungZiele = useRef<Map<string, NavigateOptions>>(new Map());
  sprungZiele.current = new Map((kontext.art === "objekt" ? hauptNavigation(t, ich, kontextFonds?.id ?? null) : kontext.gruppen).flatMap((g) => g.items.map((i) => [i.id, i.ziel] as const)));
  useEffect(() => {
    const zustand: { gSeit: number | null } = { gSeit: null };
    const beiTaste = (e: KeyboardEvent) => {
      // Die Einstellung gilt sofort, ohne Neuladen.
      if (!tastenfolgenAn(nutzerId) || !zaehltFuerFolge(e)) {
        zustand.gSeit = null;
        return;
      }
      const id = folgeSchritt(zustand, e.key, Date.now());
      const ziel = id ? sprungZiele.current.get(id) : undefined;
      if (!ziel) return;
      e.preventDefault();
      setMobilOffen(false);
      void router.navigate(ziel);
    };
    document.addEventListener("keydown", beiTaste);
    return () => document.removeEventListener("keydown", beiTaste);
  }, [nutzerId, router]);
  // Tastenfolgen in der Leiste kennzeichnen (nur, wenn sie für die Person auf diesem Gerät gelten).
  const folgenAn = tastenfolgenAn(nutzerId);
  const zuNav = (definitionen: NavGruppeDefinition[]): NavGruppe[] =>
    definitionen.map((g) => ({
      id: g.id,
      label: g.label,
      items: g.items.map((i) => ({ id: i.id, label: i.label, icon: i.icon, aktiv: i.aktiv(ort), zaehler: i.zaehler, status: i.status, taste: folgenAn && kontext.art !== "objekt" ? tasteFuer(i.id) : undefined, ...linkAn(i.ziel) })),
    }));
  const gruppen = zuNav(kontext.gruppen);
  const krumen: Brotkrume[] = seitenKruemel?.krumen ?? brotkruemel(t, ort, kontext);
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
  // Zurück folgt der Herkunft (`back=<pfad>`), wenn die Adresse eine trägt; sonst dem Rückweg des Kontexts.
  const herkunft = sicheresZiel(roh.herkunft);
  const zurueck = herkunft
    ? {
        label: t.nav.zurueck,
        href: herkunft,
        onClick: (e: MouseEvent<HTMLAnchorElement>) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          setMobilOffen(false);
          router.history.push(herkunft);
        },
        onVorladen: () => undefined,
      }
    : seitenKruemel?.zurueck ? { label: seitenKruemel.zurueck.label, ...linkAn(seitenKruemel.zurueck.ziel) }
    : kontext.zurueck ? { label: kontext.zurueck.label, ...linkAn(kontext.zurueck.ziel) } : undefined;

  return (
    <KontextLeisteKontext.Provider value={setObjekt}>
    <KruemelKontext.Provider value={setSeitenKruemel}>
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
        fondsUmschalter={fondsUmschalter}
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
            <HeuteZaehler />
          </div>
        </header>
        <main id="inhalt" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
    {sucheOffen ? (
      <SuchDialogRahmen onSchliessen={schliesseSuche} orte={suchOrte(kontext, kontext.art === "global" ? [] : leistenZiele({ art: "global", gruppen: hauptNavigation(t, ich, null), pfad: [] }))} />
    ) : null}
    {ich ? (
      <Suspense fallback={null}>
        <ThemaAbgleich />
      </Suspense>
    ) : null}
    </KruemelKontext.Provider>
    </KontextLeisteKontext.Provider>
  );
}

/** Befehle der Suche: die Ziele der aktuellen Leiste und die über alle Fonds, ohne doppelte Ziele (Einträge ohne Fonds stehen in beiden Zuständen gleich da). */
function suchOrte(kontext: Kontext, global: ReturnType<typeof leistenZiele>): ReturnType<typeof leistenZiele> {
  const eigene = leistenZiele(kontext);
  const schluessel = (z: ReturnType<typeof leistenZiele>[number]) => JSON.stringify(z.ziel);
  const globaleZiele = new Set(global.map(schluessel));
  return [...eigene.filter((z) => !globaleZiele.has(schluessel(z))), ...global];
}
