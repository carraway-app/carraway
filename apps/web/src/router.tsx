import { portfolioFilter, type PortfolioFilter } from "./lib/portfolio-filter";
import { Suspense } from "react";
import { parseSearch, stringifySearch } from "./lib/url-suche";
import { tabSuche, type TabSuche } from "./lib/tabs";
import { waehrungSuche, type WaehrungSuche } from "./lib/waehrung";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { letztesQuartalsende } from "./lib/zeit";
// Die Abfragen von Datenübernahme, Buchhaltung und Meldewesen laden mit ihrer Seite (dynamischer Import), nicht im Anfangsumfang: die Dateien tragen auch die Änderungsfunktionen.
const apiImport = () => import("./api/import");
const apiBuchhaltung = () => import("./api/buchhaltung");
const apiMeldewesen = () => import("./api/meldewesen");
// Nur die Abfragen der Hülle stehen im Anfangsumfang; die der übrigen Seiten laden in deren Loader (dynamischer Import, parallel zur Seite).
import { fondsListe, fondsUebersicht, STALE_ZEIT } from "./api/abfragen-kern";
const abfragen = () => import("./api/abfragen");
import { AUTH_SEITEN, ichAbfrage, ladeIch, sicheresZiel, umgebungAbfrage } from "./api/anmeldung";
import { ApiFehler } from "./api/client";
import { meldeSitzungsFehler, setzeSitzungsHandler } from "./api/sitzung";
import { Huelle, ladeAnwendungsHuelle } from "./komponenten/Huelle";
import { FondsSeitenskelett, Seitenskelett } from "./komponenten/Skelett";
import { wirksamerFonds } from "./lib/fonds";
import { fachseiteAusPfad } from "./lib/fondsseiten";
import { standAusUrl } from "./lib/zeit";
import { ladeSeitentexte } from "./i18n";
import { letzterFonds } from "./zustand";
import { startseite } from "./lib/startseite";
import { alle, erweiterungen } from "./erweiterung";
import type { Eingabe } from "./weiterleitungen";
import { abgetrennteAnsicht } from "./lib/abgetrennte-ansicht";
import { kannWeiterleiten, suchAlias } from "./weiterleitungen.sofort";

const rechte = () => import("./lib/rechte");

/**
 * Wächter einer Seite, die einen Bereich braucht: ohne ihn zeigt die Seite die Ansicht „Kein Zugriff für Ihre Rolle“ (`Fehleransicht`), noch vor
 * jeder Anfrage. Dieselbe Prüfung wie in der API für Daten ohne Fonds (`darf` ohne Fonds): der Bereich und die Stufe irgendwo oder über eine Gruppe.
 */
const verlangeBereich = (bereich: string) => async ({ context }: { context: RouterKontext }): Promise<void> => {
  const ich = await context.queryClient.ensureQueryData(ichAbfrage());
  if (!(await rechte()).darf(ich, "betrachter", null, bereich)) throw new ApiFehler("forbidden", 403);
};

export function erstelleQueryClient(optionen: { wiederholen?: boolean } = {}) {
  const wiederholen = optionen.wiederholen ?? true;
  return new QueryClient({
    // Läuft die Sitzung während der Arbeit ab oder verlangt der Server Passwortwechsel oder zweiten Faktor, führt jede Antwort darauf zur passenden Seite.
    queryCache: new QueryCache({ onError: meldeSitzungsFehler }),
    mutationCache: new MutationCache({ onError: meldeSitzungsFehler }),
    defaultOptions: {
      queries: {
        staleTime: STALE_ZEIT,
        // Clientfehler (4xx) werden nicht wiederholt, sie ändern sich nicht von selbst.
        retry: (anzahl, fehler) => wiederholen && anzahl < 1 && !(fehler instanceof ApiFehler && fehler.status >= 400 && fehler.status < 500),
      },
    },
  });
}

interface RouterKontext {
  queryClient: QueryClient;
  mitHuelle?: boolean;
}

const ListenSkelett = () => <Seitenskelett zeilen={5} />;
const DetailSkelett = () => <Seitenskelett zeilen={4} />;
const LangesSkelett = () => <Seitenskelett zeilen={8} />;
const Fehlerdetail = lazyRouteComponent(() => import("./komponenten/Fehleransicht"), "Fehleransicht");
function Fehleransicht(props: React.ComponentProps<typeof Fehlerdetail>) {
  return <Suspense fallback={<Seitenskelett />}><Fehlerdetail {...props} /></Suspense>;
}
const NichtGefunden = lazyRouteComponent(() => import("./seiten/NichtGefunden"), "NichtGefunden");

/** Rücksprungziel aus der URL: nur Pfade der eigenen Oberfläche (siehe `sicheresZiel`). */
const rueckkehr = (suche: Record<string, unknown>): { weiter?: string } => {
  const weiter = sicheresZiel(suche.weiter);
  return weiter ? { weiter } : {};
};

const wurzel = createRootRouteWithContext<RouterKontext>()({
  /**
   * Wächter der Anmeldung, in der Reihenfolge der API: ohne Sitzung (401) zur Anmeldung mit Rücksprungziel, dann Startpasswort
   * ändern (`passwortAendern`), dann zweiten Faktor einrichten (`zweiFaktorErforderlich`). Anmeldung und Einrichtung sind offen.
   */
  beforeLoad: async ({ context, location, matches }) => {
    const qc = context.queryClient;
    const pfad = location.pathname.replace(/\/$/, "") || "/";
    if (abgetrennteAnsicht() && (AUTH_SEITEN.includes(pfad) || /^\/(settings|administration)(\/|$)/.test(pfad))) {
      throw redirect({ to: "/", replace: true });
    }
    const ruecksprung = Object.hasOwn(location.search, "token") ? pfad : location.href;
    // Auch ohne Erweiterung führen gültige Portaladressen nach der Anmeldung zum Portalhinweis.
    const portalAdresse = /^\/portal(?:\/documents|\/funds\/[^/]+)?\/?$/.test(pfad);
    if (matches.some((match) => match.routeId === "/$") && !portalAdresse) {
      const ich = await ladeIch().catch(() => null);
      if (ich && !ich.investor && !ich.passwortAendern && !ich.zweiFaktorErforderlich) {
        qc.setQueryData(ichAbfrage().queryKey, ich);
        // Auch die Nicht-gefunden-Seite steht im Rahmen der Anwendung: dessen Texte vor dem Zeichnen holen.
        await Promise.all([ladeSeitentexte(pfad), ladeAnwendungsHuelle()]);
        return { mitHuelle: true };
      }
      return;
    }
    // Der Link aus der Mail (Passwort festlegen) gilt für jede Person, auch wenn gerade jemand angemeldet ist; die Seite braucht keine Sitzung.
    if (pfad === "/set-password") {
      await ladeSeitentexte(pfad);
      return;
    }
    // Die Texte der Seite (große Bereiche des Wörterbuchs) stehen vor dem Zeichnen bereit, parallel zur Umgebung.
    // Erst nach der Sitzungsprüfung steht fest, ob der interne Rahmen gebraucht wird.
    const weitererEinstieg = alle("einstiege").some((e) => e.passt(pfad));
    await Promise.all([ladeSeitentexte(pfad), qc.ensureQueryData(umgebungAbfrage()).catch(() => undefined)]);
    const ich = await qc.fetchQuery(ichAbfrage()).catch((fehler: unknown) => {
      if (fehler instanceof ApiFehler && fehler.status === 401) return null;
      throw fehler;
    });
    if (!ich) {
      if (pfad === "/sign-in" || pfad === "/setup" || pfad === "/forgot-password") return;
      throw redirect({ to: "/sign-in", search: { weiter: ruecksprung }, replace: true });
    }
    const sperre = ich.passwortAendern ? "/change-password" : ich.zweiFaktorErforderlich ? "/two-factor-setup" : null;
    if (sperre) {
      if (pfad !== sperre) throw redirect({ to: sperre, search: { weiter: ruecksprung }, replace: true });
      return;
    }
    // Investor-Benutzer gehören ins LP-Portal (Erweiterung, eigener Einstieg): jede andere Seite der Anwendung führt dorthin, noch bevor sie Daten lädt.
    // Ohne Erweiterung erklärt eine Seite im Anmelderahmen den Portalzugang.
    if (ich.investor) {
      const portalStart = alle("einstiege").find((e) => e.fuerInvestoren)?.fuerInvestoren ?? "/portal-notice";
      if (!weitererEinstieg && pfad !== portalStart) throw redirect({ to: portalStart as never, replace: true });
      return;
    }
    // Wer angemeldet und frei ist, braucht die Anmelde- und Einrichtungsseiten nicht.
    if (AUTH_SEITEN.includes(pfad)) throw redirect({ to: "/", replace: true });
    if (!weitererEinstieg) await ladeAnwendungsHuelle();
  },
  component: Huelle,
  notFoundComponent: NichtGefunden,
  errorComponent: Fehleransicht,
});

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function istKalendertag(wert: unknown): wert is string {
  if (typeof wert !== "string" || !DATUM.test(wert)) return false;
  const datum = new Date(`${wert}T00:00:00Z`);
  return Number.isFinite(datum.getTime()) && datum.toISOString().slice(0, 10) === wert;
}

/**
 * Stichtag (`JJJJ-MM-TT`) und Wissensstand aus der URL; ungültige Angaben fallen weg. Auch `loaderDeps` prüft damit
 * noch einmal: Der Router reicht dem Loader die Suche inklusive roher Werte aus der URL, die eine Seite nicht überschreibt.
 */
function stichtagUndStand(suche: Record<string, unknown>): { stichtag?: string; stand?: string } {
  const stand = standAusUrl(suche.stand);
  return {
    ...(istKalendertag(suche.stichtag) ? { stichtag: suche.stichtag } : {}),
    ...(stand ? { stand } : {}),
  };
}

/**
 * Leitet auf das Ziel der Weiterleitungstabelle (`weiterleitungen.ts`), wenn für die Route und die Suche eine gilt. Die Tabelle lädt erst, wenn eine
 * Weiterleitung gelten kann (`kannWeiterleiten`); Adressen von heute warten nicht auf sie.
 */
async function leiteWeiter(route: string, params: Record<string, string>, search: Record<string, unknown>, zusatz: Pick<Eingabe, "eigeneSeiten" | "fonds" | "firma"> = {}): Promise<void> {
  // Mit aufgelöster Firma (frühere Adressen von Beteiligung und Organisation) fragt der Router die Tabelle immer.
  if (!zusatz.firma && !kannWeiterleiten(route, search)) return;
  const { weiterleitungVon } = await import("./weiterleitungen");
  const ziel = weiterleitungVon(route, { params, search, zeit: stichtagUndStand(search), ...zusatz });
  if (ziel) throw redirect({ to: ziel.to as never, ...(ziel.params ? { params: ziel.params as never } : {}), search: ziel.search as never, replace: true });
}

/** Frühere Liste mit dem Fonds in der Suche: leitet in den Fonds aus `fondsId` oder den zuletzt gewählten (Weiterleitungstabelle). */
async function leiteInDenFonds(route: string, queryClient: QueryClient, search: Record<string, unknown>): Promise<void> {
  const liste = await queryClient.ensureQueryData(fondsListe());
  const fonds = wirksamerFonds(liste, typeof search.fondsId === "string" ? search.fondsId : undefined)?.id;
  await leiteWeiter(route, {}, search, fonds ? { fonds } : {});
}

/** `fondsId` aus der Suche früherer Listenadressen. */
const fondsIdSuche = (suche: Record<string, unknown>): { fondsId?: string } => (typeof suche.fondsId === "string" && suche.fondsId !== "" ? { fondsId: suche.fondsId } : {});
const KeinFondsSeite = lazyRouteComponent(() => import("./seiten/Platzhalter"), "KeinFonds");

/** Frühere Liste mit dem Fonds in der Suche: Route, die in den Fonds weiterleitet; ohne sichtbaren Fonds bleibt sie mit dem Hinweis stehen. */
const alteFondsListe = <S extends object>(path: "/reports/templates" | "/interest-runs" | "/vouchers" | "/accounting", validateSearch: (suche: Record<string, unknown>) => S) =>
  createRoute({
    getParentRoute: () => wurzel,
    path,
    validateSearch,
    beforeLoad: ({ context, search }) => leiteInDenFonds(path, context.queryClient, search as Record<string, unknown>),
    component: KeinFondsSeite,
  });

const start = createRoute({
  getParentRoute: () => wurzel,
  path: "/",
  // Startseite (Entscheidung 532): Vorgabe Heute; je Person und Gerät wählbar die Portfolioübersicht oder der zuletzt gewählte Fonds. Ist die Wahl
  // nicht nutzbar (kein Bereich Portfolio, kein gemerkter sichtbarer Fonds), führt der Start auf Heute.
  beforeLoad: async ({ context }) => {
    const { darf, hatBereich } = await rechte();
    const ich = await context.queryClient.fetchQuery(ichAbfrage());
    const arbeitsbereich = !abgetrennteAnsicht() && await alle("arbeitsbereich")[0]?.startziel().catch(() => undefined);
    if (arbeitsbereich) throw redirect({ to: arbeitsbereich as never, replace: true });
    const wahl = startseite(ich.id);
    if (wahl === "portfolio" && hatBereich(ich, "portfolio")) throw redirect({ to: "/portfolio", search: {}, replace: true });
    if (wahl === "fonds") {
      const fonds = await context.queryClient.ensureQueryData(fondsListe());
      const gemerkt = fonds.find((f) => f.id === letzterFonds());
      if (gemerkt && darf(ich, "betrachter", gemerkt.id, "portfolio")) throw redirect({ to: "/funds/$fundId", params: { fundId: gemerkt.id }, search: {}, replace: true });
    }
    throw redirect({ to: "/today", replace: true });
  },
});

/** Geöffnete Kapitalbewegung in den Kapitalkonten (UUID). */
const bewegungSuche = (wert: unknown): { bewegungId?: string } => (typeof wert === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(wert) ? { bewegungId: wert } : {});

/**
 * Fondsliste. Früher trug die Adresse auch den Fonds und den Bereich der Fondsverwaltung (`/funds?fundId=…&tab=…`); solche Adressen
 * führen über die Weiterleitungstabelle auf die Bereiche im Fonds.
 */
const fondsVerwaltung = createRoute({
  getParentRoute: () => wurzel,
  path: "/funds",
  validateSearch: (suche: Record<string, unknown>): { fondsId?: string; stichtag?: string; stand?: string; bewegungId?: string; seite?: string } & TabSuche => ({
    // Fondswahl für Seiten, die es nur je Fonds gibt (Entscheidung 530); die Seite prüft den Eintrag gegen ihre Liste.
    ...(typeof suche.seite === "string" && /^[a-z][a-z-]{0,39}$/.test(suche.seite) ? { seite: suche.seite } : {}),
    ...fondsIdSuche(suche),
    ...tabSuche(suche),
    ...stichtagUndStand(suche),
    ...(suche.tab === "kapital" ? bewegungSuche(suche.bewegungId) : {}),
  }),
  beforeLoad: ({ search }) => leiteWeiter("/funds", {}, search),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Fondsverwaltung"), "FondsverwaltungSeite"),
});

/** Die Übersicht ist die Seite ohne weiteren Pfadteil hinter dem Fonds (mit oder ohne Schrägstrich am Ende). */
const FONDS_UEBERSICHT_PFAD = /^\/funds\/[^/]+\/?$/;

/**
 * Rahmen aller Fondsseiten (Kopf mit Kennzahlen über dem Bereich, siehe `seiten/Fondsrahmen`). Der Rahmen liest die Übersicht des
 * Fonds: auf der Übersicht mit Stichtag und Wissensstand aus der Adresse, auf allen anderen Bereichen den aktuellen Stand, denn deren
 * `stichtag` (Bewertungsrunde) meint etwas anderes. Der Loader holt genau diesen Schlüssel vor und läuft bei jedem Wechsel zwischen
 * den Bereichen neu (blockierend, aber aus dem Zwischenspeicher), damit der Rahmen nie auf Daten wartet.
 */
const fondsRahmen = createRoute({
  getParentRoute: () => wurzel,
  path: "/funds/$fundId",
  // Der gewählte Stichtag bleibt beim Wechsel zwischen den Seiten eines Fonds in der Adresse.
  search: {
    middlewares: [({ search, next }) => {
      const neu = next(search);
      const { stichtag } = search as { stichtag?: string };
      return stichtag === undefined || "stichtag" in neu ? neu : { ...neu, stichtag };
    }],
  },
  shouldReload: true,
  loader: {
    handler: async ({ context, params, location }) => {
      // Fachseiten (Finanzen, Meldewesen, Berichte, Fondsverwaltung) zeigen den Kopf mit den Kennzahlen nicht und brauchen die Übersicht nicht (Bereich Portfolio).
      if (fachseiteAusPfad(location.pathname)) {
        const liste = await context.queryClient.ensureQueryData(fondsListe());
        if (!liste.some((f) => f.id === params.fundId)) throw new ApiFehler("fund_not_found", 404);
        return;
      }
      const { stichtag, stand } = FONDS_UEBERSICHT_PFAD.test(location.pathname) ? { stichtag: letztesQuartalsende(), ...stichtagUndStand(location.search) } : { stichtag: stichtagUndStand(location.search).stichtag ?? letztesQuartalsende(), stand: undefined };
      await Promise.all([context.queryClient.ensureQueryData(fondsListe()), context.queryClient.ensureQueryData(fondsUebersicht(params.fundId, stichtag, stand))]);
    },
    staleReloadMode: "blocking",
  },
  pendingComponent: FondsSeitenskelett,
  errorComponent: (props) => <Fehleransicht {...props} mitFondsTitel />,
  component: lazyRouteComponent(() => import("./seiten/Fondsrahmen"), "Fondsrahmen"),
});

const portfolio = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "/",
  // `hervorgehoben` ist die Id einer Beteiligung, die nach dem Übergang aus dem Dealflow markiert wird.
  // `stand` ist der Wissensstand als Zeitstempel in UTC (siehe `lib/zeit.ts`). Diese Angaben gelten nur für die Übersicht.
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string; stand?: string; hervorgehoben?: string; positionsstatus?: PortfolioFilter } & TabSuche & WaehrungSuche => {
    const positionsstatus = portfolioFilter(suche.positionsstatus);
    return {
      ...stichtagUndStand(suche),
      ...tabSuche(suche),
      ...waehrungSuche(suche),
      ...(positionsstatus ? { positionsstatus } : {}),
      ...(typeof suche.hervorgehoben === "string" && suche.hervorgehoben !== "" ? { hervorgehoben: suche.hervorgehoben } : {}),
    };
  },
  beforeLoad: ({ params, search }) => leiteWeiter("/funds/$fundId/", params, search),
  component: lazyRouteComponent(() => import("./seiten/Portfolio"), "PortfolioSeite"),
});

const kennzahlenabfragen = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "metrics",
  // Stichtag wählt das Quartal der Übersicht (Link von Quartal, Issue #647); `abfrageId` öffnet die Prüfung einer Abfrage (Link von Heute).
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string; abfrageId?: string } & TabSuche => ({
    ...tabSuche(suche),
    ...nurStichtag(suche),
    ...(typeof suche.abfrageId === "string" && /^[0-9a-f-]{36}$/i.test(suche.abfrageId) ? { abfrageId: suche.abfrageId } : {}),
  }),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Kennzahlenabfragen"), "KennzahlenabfragenSeite"),
});

const meldungen = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "filings",
  // Stichtag als Filter der Läufe (Link von Quartal, Issue #647).
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string } & TabSuche => ({ ...tabSuche(suche), ...nurStichtag(suche) }),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Meldungen"), "MeldungenSeite"),
});

const meldelauf = createRoute({
  getParentRoute: () => wurzel,
  path: "/filings/$id",
  loader: async ({ context, params }) => {
    const { meldeLauf } = await apiMeldewesen();
    const [detail] = await Promise.all([context.queryClient.ensureQueryData(meldeLauf(params.id)), context.queryClient.ensureQueryData(fondsListe())]);
    return { fondsId: detail.fondsId };
  },
  pendingComponent: Seitenskelett,
  validateSearch: (suche: Record<string, unknown>): TabSuche => tabSuche(suche),
  component: lazyRouteComponent(() => import("./seiten/Meldelauf"), "MeldelaufSeite"),
});

const szenarien = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "scenarios",
  // Nur noch für die frühere Adresse `?tab=bewertung` (Bewertungsszenarien haben eine eigene Seite, Entscheidung 576).
  validateSearch: (suche: Record<string, unknown>): TabSuche => tabSuche(suche),
  beforeLoad: ({ params, search }) => leiteWeiter("/funds/$fundId/scenarios", params, search),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Szenarien"), "SzenarienSeite"),
});

const bewertungsszenarien = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "valuation-scenarios",
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Bewertungsszenarien"), "BewertungsszenarienSeite"),
});

const reserven = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "reserves",
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Reserven"), "ReservenSeite"),
});

const fondsZinsenRoute = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "interest",
  validateSearch: stichtagUndStand,
  loaderDeps: ({ search }) => ({ stichtag: search.stichtag, stand: search.stand }),
  loader: async ({ context, params, deps }) => {
    const { fondsZinsen } = await import("./api/zinsen");
    void context.queryClient.prefetchQuery(fondsZinsen(params.fundId, deps.stichtag ?? letztesQuartalsende(), deps.stand));
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Zinsen"), "FondsZinsenSeite"),
});

const bewertungsrunde = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "valuation-round",
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string; freigabe?: boolean } => ({
    ...(istKalendertag(suche.stichtag) ? { stichtag: suche.stichtag } : {}),
    ...(suche.freigabe === true ? { freigabe: true } : {}),
  }),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Bewertungsarbeitsraum"), "BewertungsarbeitsraumSeite"),
});

/** Stammdaten des Fonds: Abschnitte untereinander, `tab` springt zu einem Abschnitt (Gremien, Zinsabgrenzung, Periodensperre, Felder). */
const fondsEinstellungen = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "settings",
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string; stand?: string } & TabSuche => ({ ...tabSuche(suche), ...stichtagUndStand(suche) }),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Fondsverwaltung"), "FondsEinstellungenSeite"),
});

/** Kapitalkonten des Fonds: Abrufe, Ausschüttungen, Entwürfe und Freigabe; `bewegungId` öffnet eine Bewegung. */
const fondsKapital = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "capital",
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string; stand?: string; bewegungId?: string } => ({ ...stichtagUndStand(suche), ...bewegungSuche(suche.bewegungId) }),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Fondsverwaltung"), "FondsKapitalSeite"),
});

const fondsInvestoren = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "investors",
  validateSearch: stichtagUndStand,
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Fondsverwaltung"), "FondsInvestorenSeite"),
});

const fondsDokumente = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "documents",
  validateSearch: stichtagUndStand,
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Fondsverwaltung"), "FondsDokumenteSeite"),
});

const zielfondsRoute = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "target-funds",
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Zielfonds"), "ZielfondsSeite"),
});

/** Portfolio-Dashboard über alle sichtbaren Fonds (Hauswährung); Stichtag und Wissensstand in der Adresse. */
const portfolioDashboardRoute = createRoute({
  getParentRoute: () => wurzel,
  path: "/portfolio",
  validateSearch: stichtagUndStand,
  beforeLoad: verlangeBereich("portfolio"),
  pendingComponent: () => <Seitenskelett kacheln={6} />,
  component: lazyRouteComponent(() => import("./seiten/PortfolioDashboard"), "PortfolioDashboardSeite"),
});

const journalRoute = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "journal",
  validateSearch: (suche: Record<string, unknown>): { von?: string; bis?: string; typ?: string; beteiligungId?: string; bewertungen?: "1"; stand?: string } => ({
    ...(istKalendertag(suche.von) ? { von: suche.von } : {}),
    ...(istKalendertag(suche.bis) ? { bis: suche.bis } : {}),
    ...(typeof suche.typ === "string" && /^[a-z_,]+$/.test(suche.typ) ? { typ: suche.typ } : {}),
    ...(typeof suche.beteiligungId === "string" && suche.beteiligungId !== "" ? { beteiligungId: suche.beteiligungId } : {}),
    // Der Router liest die URL als JSON: aus `1` wird die Zahl 1.
    ...(suche.bewertungen === "1" || suche.bewertungen === 1 ? { bewertungen: "1" as const } : {}),
    ...stichtagUndStand({ stand: suche.stand }),
  }),
  pendingComponent: LangesSkelett,
  component: lazyRouteComponent(() => import("./seiten/Journal"), "JournalSeite"),
});

const UUID_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ansicht aus der URL: die ID einer gespeicherten Ansicht oder `keine` (Vorgabe ohne gespeicherte Standardansicht); sonst entfällt sie. */
const ansichtSuche = (wert: unknown): { ansicht?: string } => (typeof wert === "string" && (wert === "keine" || UUID_ID.test(wert)) ? { ansicht: wert } : {});
const textSuche = (wert: unknown): { suche?: string } => (typeof wert === "string" && wert.trim() !== "" ? { suche: wert.trim().slice(0, 200) } : {});

const pipelineFilterwert = (wert: unknown): string | undefined =>
  typeof wert === "string" && (wert === "-" || UUID_ID.test(wert)) ? wert : undefined;

const dealflow = createRoute({
  getParentRoute: () => wurzel,
  path: "/dealflow",
  beforeLoad: verlangeBereich("dealflow"),
  validateSearch: (suche: Record<string, unknown>): {
    bereich?: "eingang" | "meine" | "pipeline";
    umfang?: "alle" | "meine";
    darstellung?: "board" | "liste";
    gruppe?: "dealtyp";
    status?: "alle" | "offen" | "abgesagt" | "investiert";
    fondsId?: string;
    investmentmanagerId?: string;
    projektleiterId?: string;
    ansicht?: string;
    suche?: string;
    neu?: "1";
    deal?: string;
    liste?: string;
  } => ({
    ...(typeof suche.liste === "string" && UUID_ID.test(suche.liste) ? { liste: suche.liste } : {}),
    ...(suche.bereich === "eingang" || suche.bereich === "meine" || suche.bereich === "pipeline" ? { bereich: suche.bereich } : {}),
    ...(typeof suche.deal === "string" && /^[A-Za-z0-9-]{1,64}$/.test(suche.deal) ? { deal: suche.deal } : {}),
    ...(suche.neu === "1" || suche.neu === 1 ? { neu: "1" as const } : {}),
    ...(suche.status === "alle" || suche.status === "offen" || suche.status === "abgesagt" || suche.status === "investiert" ? { status: suche.status } : {}),
    ...(suche.umfang === "alle" || suche.umfang === "meine" ? { umfang: suche.umfang } : {}),
    ...(suche.darstellung === "board" || suche.darstellung === "liste" ? { darstellung: suche.darstellung } : {}),
    ...(suche.gruppe === "dealtyp" ? { gruppe: "dealtyp" as const } : {}),
    ...Object.fromEntries(["fondsId", "investmentmanagerId", "projektleiterId"].flatMap((feld) => {
      const wert = pipelineFilterwert(suche[feld]);
      return wert ? [[feld, wert]] : [];
    })),
    ...ansichtSuche(suche.ansicht),
    ...textSuche(suche.suche),
  }),
  pendingComponent: LangesSkelett,
  component: lazyRouteComponent(() => import("./seiten/Dealflow"), "DealflowSeite"),
});

const aufgabenSuche = (suche: Record<string, unknown>): TabSuche & { hervorgehoben?: string } => ({
  ...tabSuche(suche),
  ...(typeof suche.hervorgehoben === "string" && UUID_ID.test(suche.hervorgehoben) ? { hervorgehoben: suche.hervorgehoben } : {}),
});

const organisation = createRoute({
  getParentRoute: () => wurzel,
  path: "/organizations/$id",
  // Eine Organisation, die eine Firma ist, öffnet die Unternehmensakte (Weiterleitungstabelle); andere Arten und fehlende Rechte bleiben hier.
  beforeLoad: async ({ context, params, search }) => leiteWeiter("/organizations/$id", params, search, { firma: await (await abfragen()).firmaDerOrganisation(context.queryClient, params.id) }),
  loader: async ({ context, params }) => {
    const { organisationDetail, organisationAktivitaeten } = await abfragen();
    await Promise.all([context.queryClient.ensureQueryData(organisationDetail(params.id)), context.queryClient.ensureQueryData(organisationAktivitaeten(params.id))]);
  },
  pendingComponent: DetailSkelett,
  validateSearch: aufgabenSuche,
  component: lazyRouteComponent(() => import("./seiten/Organisation"), "OrganisationSeite"),
});

const deal = createRoute({
  getParentRoute: () => wurzel,
  path: "/deals/$id",
  loader: async ({ context, params }) => {
    const { dealDetail } = await abfragen();
    await Promise.all([context.queryClient.ensureQueryData(dealDetail(params.id)), context.queryClient.ensureQueryData(fondsListe())]);
  },
  pendingComponent: Seitenskelett,
  validateSearch: aufgabenSuche,
  component: lazyRouteComponent(() => import("./seiten/Deal"), "DealSeite"),
});

const auswertung = createRoute({
  getParentRoute: () => wurzel,
  path: "/dealflow/analytics",
  beforeLoad: verlangeBereich("dealflow"),
  validateSearch: (suche: Record<string, unknown>): { von?: string; bis?: string; fondsId?: string } & TabSuche => ({
    ...(istKalendertag(suche.von) ? { von: suche.von } : {}),
    ...(istKalendertag(suche.bis) ? { bis: suche.bis } : {}),
    ...(typeof suche.fondsId === "string" && suche.fondsId !== "" ? { fondsId: suche.fondsId } : {}),
    ...tabSuche(suche),
  }),
  loaderDeps: ({ search }) => ({ von: search.von, bis: search.bis, fondsId: search.fondsId }),
  // Nicht warten: Filteränderungen sollen die Seite nicht durch den Ladezustand ersetzen; die Seite zeigt ihn selbst.
  loader: async ({ context, deps }) => {
    const { trichter } = await abfragen();
    void context.queryClient.prefetchQuery(trichter(deps));
  },
  component: lazyRouteComponent(() => import("./seiten/Auswertung"), "AuswertungSeite"),
});

const registerUebersicht = createRoute({
  getParentRoute: () => wurzel,
  path: "/register",
  beforeLoad: verlangeBereich("kontakte"),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/RegisterUebersicht"), "RegisterUebersichtSeite"),
});

const kontakte = createRoute({
  getParentRoute: () => wurzel,
  path: "/contacts",
  validateSearch: (suche: Record<string, unknown>): { objekt?: "person" | "deal" | "heute"; liste?: string; ansicht?: string; suche?: string; neu?: "1"; datensatz?: string } => ({
    ...(suche.neu === "1" ? { neu: "1" as const } : {}),
    ...(typeof suche.datensatz === "string" && /^[A-Za-z0-9-]{1,64}$/.test(suche.datensatz) ? { datensatz: suche.datensatz } : {}),
    ...(suche.objekt === "person" || suche.objekt === "deal" || suche.objekt === "heute" ? { objekt: suche.objekt } : {}),
    ...(typeof suche.liste === "string" && UUID_ID.test(suche.liste) ? { liste: suche.liste } : {}),
    ...ansichtSuche(suche.ansicht),
    ...textSuche(suche.suche),
  }),
  // Die frühere Tabelle der Deals (`?objekt=deal`) führt in den Dealflow (Weiterleitungstabelle); ohne Recht im Dealflow bleibt es bei den Kontakten.
  // Die frühere Ansicht Heute (`?objekt=heute`) führt auf Heute (Entscheidung 531).
  beforeLoad: async ({ context, search }) => {
    await verlangeBereich("kontakte")({ context });
    if (search.objekt === "heute") await leiteWeiter("/contacts", {}, search);
    if (search.objekt !== "deal") return;
    const ich = await context.queryClient.ensureQueryData(ichAbfrage());
    if (!(await rechte()).darf(ich, "betrachter", null, "dealflow")) throw redirect({ to: "/contacts", search: {}, replace: true });
    await leiteWeiter("/contacts", {}, search);
  },
  component: lazyRouteComponent(() => import("./seiten/Kontakte"), "KontaktePage"),
});

const person = createRoute({
  getParentRoute: () => wurzel,
  path: "/people/$id",
  validateSearch: aufgabenSuche,
  loader: async ({ context, params }) => {
    const { personAktivitaeten, personDetail } = await abfragen();
    void context.queryClient.prefetchQuery(personAktivitaeten(params.id));
    await context.queryClient.ensureQueryData(personDetail(params.id));
  },
  pendingComponent: DetailSkelett,
  component: lazyRouteComponent(() => import("./seiten/Person"), "PersonSeite"),
});

/** Neue Kontakte aus Postfach und Kalender: Vorschläge aus dem eigenen Postfach (die API zeigt nur diese). */
const kontaktVorschlaege = createRoute({
  getParentRoute: () => wurzel,
  path: "/contacts/suggestions",
  beforeLoad: verlangeBereich("kontakte"),
  component: lazyRouteComponent(() => import("./seiten/KontaktVorschlaege"), "KontaktVorschlaegeSeite"),
});

const kontaktImport = createRoute({
  getParentRoute: () => wurzel,
  path: "/contacts/import",
  beforeLoad: verlangeBereich("kontakte"),
  component: lazyRouteComponent(() => import("./seiten/KontaktImport"), "KontaktImportSeite"),
});

/** Heute (Entscheidung 531): was für die Person offen ist; jede Rolle der Anwendung, der Server filtert jede Quelle nach Bereich und Fonds. */
const heuteRoute = createRoute({
  getParentRoute: () => wurzel,
  path: "/today",
  // Gewählter Vorgang (`Quelle:Kennung`) und Filter der Liste.
  validateSearch: (suche: Record<string, unknown>): { eintrag?: string; auswahl?: "approvals" | "tasks" } => ({
    ...(typeof suche.eintrag === "string" && suche.eintrag ? { eintrag: suche.eintrag } : {}),
    ...(suche.auswahl === "approvals" || suche.auswahl === "tasks" ? { auswahl: suche.auswahl } : {}),
  }),
  component: lazyRouteComponent(() => import("./seiten/Heute"), "HeuteSeite"),
});

const wiedervorlagen = createRoute({
  getParentRoute: () => wurzel,
  path: "/follow-ups",
  validateSearch: (suche: Record<string, unknown>): { zustaendig?: "ich" | "alle"; bis?: string } => ({
    ...(suche.zustaendig === "ich" || suche.zustaendig === "alle" ? { zustaendig: suche.zustaendig } : {}),
    ...(istKalendertag(suche.bis) ? { bis: suche.bis } : {}),
  }),
  beforeLoad: async ({ context }) => {
    const ich = await context.queryClient.ensureQueryData(ichAbfrage());
    if (!(await rechte()).darf(ich, "betrachter", null, "kontakte")) throw redirect({ to: "/funds", search: {}, replace: true });
  },
  loaderDeps: ({ search }) => ({ zustaendig: search.zustaendig ?? "ich", bis: search.bis }),
  // Nicht warten: Filteränderungen sollen die Seite nicht durch den Ladezustand ersetzen; die Seite zeigt ihn selbst.
  loader: async ({ context, deps }) => {
    const { wiedervorlagenListe } = await abfragen();
    void context.queryClient.prefetchQuery(wiedervorlagenListe(deps));
  },
  component: lazyRouteComponent(() => import("./seiten/WiedervorlagenListe"), "WiedervorlagenSeite"),
});

const beschlussvorlagen = createRoute({
  getParentRoute: () => wurzel,
  path: "/decision-proposals",
  beforeLoad: verlangeBereich("dealflow"),
  validateSearch: (suche: Record<string, unknown>): { fondsId?: string } => ({
    ...(typeof suche.fondsId === "string" && suche.fondsId !== "" ? { fondsId: suche.fondsId } : {}),
  }),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: DetailSkelett,
  component: lazyRouteComponent(() => import("./seiten/Beschlussvorlagen"), "BeschlussvorlagenSeite"),
});


type PositionsSuche = { stichtag?: string; stand?: string; bewertungId?: string; rundeId?: string; art?: string; gruppierung?: string } & WaehrungSuche;
/** Suche der Abschnitte einer Position (Akte der Beteiligung, Unternehmensakte). */
const positionsSuche = (suche: Record<string, unknown>): PositionsSuche => ({
  ...stichtagUndStand(suche),
  ...waehrungSuche(suche),
  ...(typeof suche.bewertungId === "string" ? { bewertungId: suche.bewertungId } : {}),
  // Gewählte Finanzierungsrunde (Reiter unter Finanzierung › Runden).
  ...(typeof suche.rundeId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(suche.rundeId) ? { rundeId: suche.rundeId } : {}),
  // Filter (`art`) und Gruppierung (`gruppierung`) der Transaktionen; die Seite ordnet unbekannte Werte dem Standard zu.
  ...Object.fromEntries(["art", "gruppierung"].flatMap((k) => (typeof suche[k] === "string" && /^[a-z]{1,16}$/.test(suche[k]) ? [[k, suche[k]]] : []))),
});

const beteiligung = createRoute({
  getParentRoute: () => wurzel,
  path: "/investments/$id",
  // Frühere Adresse (Entscheidung 529): die Beteiligung öffnet die Akte ihrer Firma im Fonds der Position (Weiterleitungstabelle), mit Ort, Sicht und
  // Stichtag; auch die frühere `ansicht=kennzahlen|esg`. Dieselbe Abfrage wie die Akte, die sie danach aus dem Speicher nimmt; ein Fehler (unbekannt,
  // keine Rechte) erscheint wie bisher.
  // Die Suche geht ungeprüft weiter; die Akte prüft sie.
  validateSearch: (suche: Record<string, unknown>) => suche,
  beforeLoad: async ({ context, params, search }) => leiteWeiter("/investments/$id", params, search, { firma: await (await abfragen()).firmaDerBeteiligung(context.queryClient, params.id, stichtagUndStand(search)) }),
});

const unternehmenListe = createRoute({
  getParentRoute: () => wurzel,
  path: "/companies",
  // Status der Position als eigener Name, damit er sich nicht mit `status` anderer Seiten mischt.
  validateSearch: (suche: Record<string, unknown>): { fondsId?: string; positionsstatus?: "aktiv" | "exit" | "insolvent" | "abgeschrieben" } => ({
    ...(typeof suche.fondsId === "string" && UUID_ID.test(suche.fondsId) ? { fondsId: suche.fondsId } : {}),
    ...(["aktiv", "exit", "insolvent", "abgeschrieben"].includes(suche.positionsstatus as string) ? { positionsstatus: suche.positionsstatus as "aktiv" } : {}),
  }),
  component: lazyRouteComponent(() => import("./seiten/Unternehmen"), "UnternehmenSeite"),
});

const unternehmensakte = createRoute({
  getParentRoute: () => wurzel,
  path: "/companies/$organisationId",
  // Wie die Akte der Beteiligung, dazu der Fonds der Position; ohne Fonds gilt die erste Position.
  validateSearch: (suche: Record<string, unknown>): { fonds?: string; herkunft?: string } & PositionsSuche & ReturnType<typeof aufgabenSuche> => ({
    // Gewählter Fonds der Position (`?fonds=…`, öffentlich `fund`).
    ...(typeof suche.fonds === "string" && UUID_ID.test(suche.fonds) ? { fonds: suche.fonds } : {}),
    ...(sicheresZiel(suche.herkunft) ? { herkunft: suche.herkunft as string } : {}),
    ...positionsSuche(suche),
    ...aufgabenSuche(suche),
  }),
  loaderDeps: ({ search }) => ({ ...stichtagUndStand(search), fonds: search.fonds }),
  // Lädt nur, was die Rechte erlauben: die Position mit Portfolio am Fonds, die Organisation mit dem Bereich Kontakte (siehe Kopf der Akte).
  loader: async ({ context, params, deps }) => (await abfragen()).ladeUnternehmensakte(context.queryClient, params.organisationId, deps),
  pendingComponent: () => <Seitenskelett kacheln={5} />,
  component: lazyRouteComponent(() => import("./seiten/Unternehmensakte"), "UnternehmensakteSeite"),
});

const kapitalQuelle = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "capital-source/$metric/$movementId/$positionId",
  validateSearch: stichtagUndStand,
  component: lazyRouteComponent(() => import("./seiten/KapitalQuelle"), "KapitalQuelle"),
});

/** Dokumente über alle Fonds (Entscheidung 535): Filter Ziel (`type`), Fonds (`fundId`) und Art (`kind`) in der Adresse. */
const ZIELE = ["beteiligung", "deal", "vorgang", "organisation", "fonds", "bewertung", "finanzierungsrunde"] as const;
const ARTEN = ["vertrag", "beschluss", "bewertung", "bericht", "beleg", "sonstiges"] as const;
const dokumenteUebergreifend = createRoute({
  getParentRoute: () => wurzel,
  path: "/documents",
  validateSearch: (suche: Record<string, unknown>): { typ?: (typeof ZIELE)[number]; fondsId?: string; art?: (typeof ARTEN)[number] } => ({
    ...(ZIELE.includes(suche.typ as never) ? { typ: suche.typ as (typeof ZIELE)[number] } : {}),
    ...(typeof suche.fondsId === "string" && /^[0-9a-f-]{36}$/i.test(suche.fondsId) ? { fondsId: suche.fondsId } : {}),
    ...(ARTEN.includes(suche.art as never) ? { art: suche.art as (typeof ARTEN)[number] } : {}),
  }),
  // Ohne Bereich Dokumente gibt es die Liste nicht (der Eintrag fehlt in der Seitenleiste): direkt aufgerufen führt die Adresse auf Heute.
  beforeLoad: async ({ context }) => {
    const ich = await context.queryClient.ensureQueryData(ichAbfrage());
    if (!(await rechte()).darf(ich, "betrachter", null, "dokumente")) throw redirect({ to: "/today", replace: true });
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/DokumenteUebergreifend"), "DokumenteUebergreifendSeite"),
});

const dokumentRoute = createRoute({
  getParentRoute: () => wurzel,
  path: "/documents/$id",
  validateSearch: (suche: Record<string, unknown>): { seite?: number; stichtag?: string; stand?: string } => {
    const n = Number(suche.seite);
    return { ...stichtagUndStand(suche), ...(Number.isInteger(n) && n >= 1 && n <= 100000 ? { seite: n } : {}) };
  },
  pendingComponent: DetailSkelett,
  component: lazyRouteComponent(() => import("./seiten/Dokument"), "DokumentSeite"),
});

/** Suche der Berichte: Reiter, Stichtag und Wissensstand der Downloads, Sprache. */
const berichteSuche = (suche: Record<string, unknown>): { stichtag?: string; stand?: string; sprache?: "de" | "en" } & TabSuche => ({
  ...stichtagUndStand(suche),
  ...tabSuche(suche),
  ...(suche.sprache === "de" || suche.sprache === "en" ? { sprache: suche.sprache } : {}),
});

/** Status der Freigabe in fondsübergreifenden Listen (Berichte, Meldungen). */
const freigabeSuche = (suche: Record<string, unknown>): { status?: "entwurf" | "geprueft" | "freigegeben"; stichtag?: string } => ({
  ...(["entwurf", "geprueft", "freigegeben"].includes(suche.status as string) ? { status: suche.status as "entwurf" } : {}),
  ...nurStichtag(suche),
});
/** Stichtag (Quartal, Entscheidung 533) als Filter der Listen über alle Fonds. */
const nurStichtag = (suche: Record<string, unknown>): { stichtag?: string } => (istKalendertag(suche.stichtag) ? { stichtag: suche.stichtag } : {});

/**
 * Berichte aller sichtbaren Fonds (Entscheidung 530). Die frühere Adresse mit Fonds (`/reports?fundId=…`) oder Reiter führt wie bisher mit allen übrigen
 * Parametern in den Fonds; ohne beides bleibt die Liste über alle Fonds.
 */
const berichteUebergreifend = createRoute({
  getParentRoute: () => wurzel,
  path: "/reports",
  validateSearch: (suche: Record<string, unknown>) => ({ ...fondsIdSuche(suche), ...berichteSuche(suche), ...freigabeSuche(suche) }),
  beforeLoad: ({ context, search }) => (kannWeiterleiten("/reports", search) ? leiteInDenFonds("/reports", context.queryClient, search) : undefined),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Uebergreifend"), "BerichteUebergreifendSeite"),
});

/** Meldeläufe aller sichtbaren Fonds (Entscheidung 530). */
const meldungenUebergreifend = createRoute({
  getParentRoute: () => wurzel,
  path: "/filings",
  validateSearch: freigabeSuche,
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Uebergreifend"), "MeldungenUebergreifendSeite"),
});

/** Bewertungen zum Stichtag aller Fonds mit Portfolio (Entscheidung 530); `status=offen` zeigt nur Stichtage mit offenen Entwürfen. */
const bewertungenUebergreifend = createRoute({
  getParentRoute: () => wurzel,
  path: "/valuations",
  validateSearch: (suche: Record<string, unknown>): { status?: "offen"; stichtag?: string } => ({ ...(suche.status === "offen" ? { status: "offen" as const } : {}), ...nurStichtag(suche) }),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Uebergreifend"), "BewertungenUebergreifendSeite"),
});

/** Kennzahlenabfragen aller Fonds mit Kennzahlen (Entscheidung 530). */
const abfragenUebergreifend = createRoute({
  getParentRoute: () => wurzel,
  path: "/metric-requests",
  validateSearch: (suche: Record<string, unknown>): { status?: "offen" | "eingereicht" | "bestaetigt" | "widerrufen"; stichtag?: string } => ({
    ...(["offen", "eingereicht", "bestaetigt", "widerrufen"].includes(suche.status as string) ? { status: suche.status as "offen" } : {}),
    ...nurStichtag(suche),
  }),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Uebergreifend"), "AbfragenUebergreifendSeite"),
});

/** Quartal (Entscheidung 533): Stufen des Quartalsabschlusses je Fonds und in Summe zum Stichtag, nur lesen. */
const quartalRoute = createRoute({
  getParentRoute: () => wurzel,
  path: "/quarter",
  validateSearch: (suche: Record<string, unknown>): { stichtag?: string; fonds?: string; ansicht?: "meine" | "offen" } => ({ ...nurStichtag(suche), ...(typeof suche.fonds === "string" ? { fonds: suche.fonds } : {}), ...(suche.ansicht === "meine" || suche.ansicht === "offen" ? { ansicht: suche.ansicht } : {}) }),
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Quartal"), "QuartalSeite"),
});

const berichte = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "reports",
  validateSearch: berichteSuche,
  pendingComponent: DetailSkelett,
  component: lazyRouteComponent(() => import("./seiten/Berichte"), "BerichteSeite"),
});

/** Frühere Adresse der Berichtsvorlagen (`/reports/templates?fundId=…`); führt in den Fonds. */
const vorlagenAlt = alteFondsListe("/reports/templates", fondsIdSuche);

const vorlagen = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "reports/templates",
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Vorlagen"), "VorlagenSeite"),
});

const bericht = createRoute({
  getParentRoute: () => wurzel,
  path: "/reports/$id",
  loader: async ({ context, params }) => {
    // Der Kontrollbericht rechnet auf dem aktuellen Stand und lädt in der Seite selbst; hier nur vorwärmen.
    const { berichtKontrolle, berichtDetail } = await abfragen();
    void context.queryClient.prefetchQuery(berichtKontrolle(params.id));
    const [detail] = await Promise.all([context.queryClient.ensureQueryData(berichtDetail(params.id)), context.queryClient.ensureQueryData(fondsListe())]);
    return { fondsId: detail.fondsId };
  },
  pendingComponent: Seitenskelett,
  validateSearch: (suche: Record<string, unknown>): TabSuche => tabSuche(suche),
  component: lazyRouteComponent(() => import("./seiten/Bericht"), "BerichtSeite"),
});

/** Frühere Adresse der Zinsläufe (`/interest-runs?fundId=…`); führt in den Fonds. */
const zinslaeufeAlt = alteFondsListe("/interest-runs", fondsIdSuche);

const zinslaeufe = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "interest-runs",
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData((await abfragen()).zinslaufListe(params.fundId));
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Zinslaeufe"), "ZinslaeufeSeite"),
});

const zinslauf = createRoute({
  getParentRoute: () => wurzel,
  path: "/interest-runs/$id",
  loader: async ({ context, params }) => {
    // Das Kontrollbericht lädt die Seite selbst; hier nur vorwärmen.
    const { zinslaufKontrolle, zinslaufDetail } = await abfragen();
    void context.queryClient.prefetchQuery(zinslaufKontrolle(params.id));
    const [detail] = await Promise.all([context.queryClient.ensureQueryData(zinslaufDetail(params.id)), context.queryClient.ensureQueryData(fondsListe())]);
    return { fondsId: detail.fondsId };
  },
  pendingComponent: Seitenskelett,
  component: lazyRouteComponent(() => import("./seiten/Zinslauf"), "ZinslaufSeite"),
});

/** Frühere Adresse der Belege (`/vouchers?fundId=…`); führt in den Fonds. */
const belegeAlt = alteFondsListe("/vouchers", fondsIdSuche);

const belege = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "vouchers",
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData((await apiBuchhaltung()).belegListe(params.fundId));
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Belege"), "BelegeSeite"),
});

const beleg = createRoute({
  getParentRoute: () => wurzel,
  path: "/vouchers/$id",
  loader: async ({ context, params }) => {
    const { belegDetail } = await apiBuchhaltung();
    const [detail] = await Promise.all([context.queryClient.ensureQueryData(belegDetail(params.id)), context.queryClient.ensureQueryData(fondsListe())]);
    return { fondsId: detail.fondsId };
  },
  pendingComponent: Seitenskelett,
  component: lazyRouteComponent(() => import("./seiten/Beleg"), "BelegSeite"),
});

/** Suche der Buchhaltung: Reiter (früher auch `bereich`), Saldenlauf und Konto einer Herkunft, Stichtag und Wissensstand. */
const buchhaltungSuche = (suche: Record<string, unknown>): { laufId?: string; konto?: string; stichtag?: string; stand?: string } & TabSuche => ({
  ...stichtagUndStand(suche),
  ...(typeof suche.laufId === "string" && typeof suche.konto === "string" ? { laufId: suche.laufId, konto: suche.konto } : {}),
  ...tabSuche(suche, suchAlias("buchhaltung-bereich")),
});

/** Frühere Adresse der Buchhaltung (`/accounting?fundId=…`); führt mit allen übrigen Parametern in den Fonds. */
const buchhaltungAlt = alteFondsListe("/accounting", (suche) => ({ ...fondsIdSuche(suche), ...buchhaltungSuche(suche) }));

const buchhaltung = createRoute({
  getParentRoute: () => fondsRahmen,
  path: "accounting",
  validateSearch: buchhaltungSuche,
  loader: ({ context, params }) => {
    void apiBuchhaltung().then(({ saldenlaeufe }) => context.queryClient.prefetchQuery(saldenlaeufe(params.fundId)));
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Buchhaltung"), "BuchhaltungSeite"),
});

const datenuebernahme = createRoute({
  getParentRoute: () => wurzel,
  path: "/import",
  // Hochladen und Prüfen verlangt mindestens die Rolle Bearbeiter; die API prüft jede Anfrage trotzdem selbst.
  beforeLoad: async ({ context }) => {
    const ich = await context.queryClient.fetchQuery(ichAbfrage());
    if (!(await rechte()).hatIrgendwoRolle(ich, "bearbeiter")) throw redirect({ to: "/", replace: true });
    await verlangeBereich("daten")({ context });
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData((await apiImport()).importLaeufe());
  },
  pendingComponent: ListenSkelett,
  component: lazyRouteComponent(() => import("./seiten/Import"), "ImportSeite"),
});

const datenuebernahmeLauf = createRoute({
  getParentRoute: () => wurzel,
  path: "/import/$id",
  validateSearch: (suche: Record<string, unknown>): TabSuche => tabSuche(suche),
  beforeLoad: async ({ context }) => {
    const ich = await context.queryClient.fetchQuery(ichAbfrage());
    if (!(await rechte()).hatIrgendwoRolle(ich, "bearbeiter")) throw redirect({ to: "/", replace: true });
    await verlangeBereich("daten")({ context });
  },
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData((await apiImport()).importLauf(params.id));
  },
  pendingComponent: Seitenskelett,
  component: lazyRouteComponent(() => import("./seiten/ImportLauf"), "ImportLaufSeite"),
});

/** Hilfe im Kontomenü: Tastaturkürzel und Hilfeseiten. */
const hilfe = createRoute({
  getParentRoute: () => wurzel,
  path: "/help",
  component: lazyRouteComponent(() => import("./seiten/Hilfe"), "HilfeSeite"),
});

/** Hilfe zum Wiederöffnen der Einrichtungsliste (Rahmen der Anwendung, jede angemeldete Person). */

const hilfeEinrichtungsliste = createRoute({
  getParentRoute: () => wurzel,
  path: "/help/setup-list",
  component: lazyRouteComponent(() => import("./seiten/HilfeEinrichtungsliste"), "HilfeEinrichtungslisteSeite"),
});

const portalHinweis = createRoute({
  getParentRoute: () => wurzel,
  path: "/portal-notice",
  component: lazyRouteComponent(() => import("./seiten/PortalHinweis"), "PortalHinweis"),
});

const anmelden = createRoute({
  getParentRoute: () => wurzel,
  path: "/sign-in",
  validateSearch: (suche: Record<string, unknown>): { weiter?: string; eingerichtet?: boolean; zweiterFaktor?: boolean } => ({
    ...(suche.zweiterFaktor === true || suche.zweiterFaktor === "true" ? { zweiterFaktor: true } : {}),
    ...rueckkehr(suche),
    ...(suche.eingerichtet === true || suche.eingerichtet === "true" ? { eingerichtet: true } : {}),
  }),
  component: lazyRouteComponent(() => import("./seiten/Anmelden"), "AnmeldenSeite"),
});

const einrichtung = createRoute({
  getParentRoute: () => wurzel,
  path: "/setup",
  component: lazyRouteComponent(() => import("./seiten/Einrichtung"), "EinrichtungSeite"),
});

const passwortVergessen = createRoute({
  getParentRoute: () => wurzel,
  path: "/forgot-password",
  component: lazyRouteComponent(() => import("./seiten/PasswortVergessen"), "PasswortVergessenSeite"),
});

const passwortSetzen = createRoute({
  getParentRoute: () => wurzel,
  path: "/set-password",
  component: lazyRouteComponent(() => import("./seiten/PasswortSetzen"), "PasswortSetzenSeite"),
});

const passwortAendern = createRoute({
  getParentRoute: () => wurzel,
  path: "/change-password",
  validateSearch: rueckkehr,
  component: lazyRouteComponent(() => import("./seiten/PasswortAendern"), "PasswortAendernSeite"),
});

const zweiFaktor = createRoute({
  getParentRoute: () => wurzel,
  path: "/two-factor-setup",
  validateSearch: rueckkehr,
  component: lazyRouteComponent(() => import("./seiten/ZweiFaktor"), "ZweiFaktorSeite"),
});

/** Persönliche Einstellungen (Etappe 17): Mails, Postfach und Kalender, Kalenderabonnement. Die Suche trägt nur Codes der Rückkehr von der Anbieterseite. */
/** Codes der Rückkehr von der Anbieterseite (OAuth): Ergebnis, Bereich, Fehler und Grund, nie Tokens. */
const rueckkehrSuche = (suche: Record<string, unknown>): { ergebnis?: string; bereich?: string; fehler?: string; grund?: string } => {
  const text = (wert: unknown) => (typeof wert === "string" && /^[A-Za-z0-9_]{1,80}$/.test(wert) ? wert : undefined);
  const e = text(suche.ergebnis);
  const b = text(suche.bereich);
  const f = text(suche.fehler);
  const g = text(suche.grund);
  return { ...(e ? { ergebnis: e } : {}), ...(b ? { bereich: b } : {}), ...(f ? { fehler: f } : {}), ...(g ? { grund: g } : {}) };
};

const einstellungenPostfach = createRoute({
  getParentRoute: () => wurzel,
  path: "/settings/mailbox",
  validateSearch: (suche: Record<string, unknown>) => ({ ...rueckkehrSuche(suche), ...tabSuche(suche) }),
  // Alle Bereiche lagen früher hier als Reiter (`?tab=…`), auch die mit eigener Seite einer Erweiterung; gespeicherte Adressen führen auf den Bereich.
  // Ohne Bereich Kontakte gibt es den Bereich Postfach nicht: Die Rückkehr der Anbieter (dann nur vom Kalender) führt mit ihren Codes auf den
  // Kalender, die Adresse sonst auf den ersten Bereich.
  beforeLoad: async ({ context, search }) => {
    await leiteWeiter("/settings/mailbox", {}, search, { eigeneSeiten: alle("einstellungenReiter") });
    const ich = await context.queryClient.ensureQueryData(ichAbfrage());
    if ((await rechte()).hatBereich(ich, "kontakte")) return;
    const rueckkehr = rueckkehrSuche(search);
    throw redirect(Object.keys(rueckkehr).length ? { to: "/settings/calendar", search: rueckkehr, replace: true } : { to: "/settings/notifications", replace: true });
  },
  component: lazyRouteComponent(() => import("./seiten/EinstellungenPostfach"), "EinstellungenPostfachSeite"),
});

const einstellungenBereich = (path: "/settings/notifications" | "/settings/display" | "/settings/security", seite: string) =>
  createRoute({
    getParentRoute: () => wurzel,
    path,
    component: lazyRouteComponent(() => import("./seiten/EinstellungenPostfach"), seite as "EinstellungenPostfachSeite"),
  });
const einstellungenBenachrichtigungen = einstellungenBereich("/settings/notifications", "EinstellungenBenachrichtigungenSeite");
/** Kalender; zeigt auch die Rückkehr von der Anbieterseite für Personen ohne Bereich Postfach (siehe `/settings/mailbox`). */
const einstellungenKalender = createRoute({
  getParentRoute: () => wurzel,
  path: "/settings/calendar",
  validateSearch: rueckkehrSuche,
  component: lazyRouteComponent(() => import("./seiten/EinstellungenPostfach"), "EinstellungenKalenderSeite"),
});
const einstellungenDarstellung = einstellungenBereich("/settings/display", "EinstellungenDarstellungSeite");
const einstellungenSicherheit = einstellungenBereich("/settings/security", "EinstellungenSicherheitSeite");

/** Der Mailversand ist ein Bereich der Verwaltung; alte Adressen führen dorthin. */
const mailversand = createRoute({
  getParentRoute: () => wurzel,
  path: "/administration/mail",
  beforeLoad: () => leiteWeiter("/administration/mail", {}, {}),
});

const verwaltung = createRoute({
  getParentRoute: () => wurzel,
  path: "/administration",
  // `bereich` ist die frühere Schreibweise des Reiters und bleibt als Alias gültig.
  validateSearch: (suche: Record<string, unknown>): TabSuche => tabSuche(suche, suchAlias("verwaltung-bereich")),
  // Nur globale Verwalter; die API prüft jede Anfrage trotzdem selbst.
  beforeLoad: async ({ context }) => {
    const ich = await context.queryClient.fetchQuery(ichAbfrage());
    if (!ich.globalVerwalter) throw redirect({ to: "/", replace: true });
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(fondsListe());
  },
  pendingComponent: Seitenskelett,
  component: lazyRouteComponent(() => import("./seiten/Verwaltung"), "VerwaltungSeite"),
});

const fondsKinder = [portfolio, kennzahlenabfragen, szenarien, bewertungsszenarien, reserven, fondsZinsenRoute, bewertungsrunde, zielfondsRoute, belege, zinslaeufe, buchhaltung, berichte, vorlagen, fondsEinstellungen, fondsKapital, fondsInvestoren, fondsDokumente, journalRoute, meldungen, kapitalQuelle];
const unbekannt = createRoute({ getParentRoute: () => wurzel, path: "$", component: NichtGefunden });
const wurzelKinder = [unbekannt, start, heuteRoute, quartalRoute, fondsVerwaltung, portfolioDashboardRoute, fondsRahmen.addChildren(fondsKinder), meldelauf, dealflow, auswertung, deal, organisation, person, beteiligung, unternehmenListe, unternehmensakte, dokumenteUebergreifend, dokumentRoute, kontakte, kontaktImport, kontaktVorschlaege, registerUebersicht, wiedervorlagen, beschlussvorlagen, berichteUebergreifend, meldungenUebergreifend, bewertungenUebergreifend, abfragenUebergreifend, vorlagenAlt, bericht, zinslaeufeAlt, zinslauf, belegeAlt, beleg, buchhaltungAlt, datenuebernahme, datenuebernahmeLauf, hilfe, hilfeEinrichtungsliste, portalHinweis, anmelden, einrichtung, passwortVergessen, passwortSetzen, passwortAendern, zweiFaktor, verwaltung, einstellungenPostfach, einstellungenBenachrichtigungen, einstellungenKalender, einstellungenDarstellung, einstellungenSicherheit, mailversand];
/** Der Baum des Kerns (Typ aller Adressen der Anwendung). */
const kernBaum = () => wurzel.addChildren(wurzelKinder);

/**
 * Hängt die Routen der Erweiterungen in den Baum (zur Laufzeit, vor dem Bau des Routers). Die Typen der Adressen kennen nur den Kern; Erweiterungen
 * navigieren zu ihren eigenen Seiten ohne Typprüfung der Adresse.
 */
function baumMitErweiterungen(): ReturnType<typeof kernBaum> {
  const zusatz = erweiterungen().map((e) => e.routen?.({ wurzel, fondsRahmen }) ?? {});
  const imFonds = zusatz.flatMap((z) => z.fondsRahmen ?? []);
  const anDerWurzel = zusatz.flatMap((z) => z.wurzel ?? []);
  if (imFonds.length === 0 && anDerWurzel.length === 0) return kernBaum();
  fondsRahmen.addChildren([...fondsKinder, ...imFonds] as unknown as typeof fondsKinder);
  return wurzel.addChildren([...wurzelKinder, ...anDerWurzel] as unknown as typeof wurzelKinder);
}

export function erstelleRouter(queryClient: QueryClient, history?: RouterHistory, basepath?: string) {
  const router = createRouter({
    parseSearch,
    stringifySearch,
    routeTree: baumMitErweiterungen(),
    context: { queryClient },
    ...(history ? { history } : {}),
    ...(basepath ? { basepath } : {}),
    // Die Daten liegen im Query-Cache; der Router lädt nur vor und fragt bei „intent“ den Cache.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: Fehleransicht,
    defaultPendingMs: 150,
    defaultPendingMinMs: 0,
    scrollRestoration: true,
    // Die Liste ist auch über den Rückweg in der Akte erreichbar, der einen neuen Verlaufseintrag anlegt.
    getScrollRestorationKey: (ort) => FONDS_UEBERSICHT_PFAD.test(ort.pathname) ? ort.href : ort.state.__TSR_key ?? ort.href,
  });

  let laeuft = false;
  setzeSitzungsHandler((ereignis) => {
    const ort = router.state.location;
    if (abgetrennteAnsicht() || laeuft || AUTH_SEITEN.includes(ort.pathname)) return;
    laeuft = true;
    void (async () => {
      try {
        if (ereignis === "abgemeldet") {
          queryClient.clear();
          await router.navigate({ to: "/sign-in", search: { weiter: ort.href }, replace: true });
        } else {
          // Erst den aktuellen Stand der Sperren holen, sonst schickt der Wächter mit veralteten Daten zurück.
          await queryClient.fetchQuery({ ...ichAbfrage(), staleTime: 0 }).catch(() => undefined);
          await router.navigate({ to: ereignis === "passwort" ? "/change-password" : "/two-factor-setup", search: { weiter: ort.href }, replace: true });
        }
      } finally {
        laeuft = false;
      }
    })();
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof erstelleRouter>;
  }
}
