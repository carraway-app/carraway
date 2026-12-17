/**
 * Weiterleitungstabelle: alle Adressen und Schreibweisen, die der Router oder eine Seite auf die heutige Adresse umschreibt, an einem Ort.
 * Der Router und die Seiten rufen diese Tabelle auf, sie halten keine eigenen Aliase. Die Tabelle ist reine Daten und Funktionen ohne Importe
 * (Anfangsumfang). Bedingung in Worten und ein Beispiel je Weiterleitung stehen nur für den Test in `weiterleitungen.beispiele.ts`, nicht im Anfangsumfang.
 * `weiterleitungen.test.tsx` prüft: jedes Ziel ist eine Route der Sitemap, und ein Ziel führt nicht in eine weitere Weiterleitung.
 *
 * Vier Arten:
 * - `WEITERLEITUNGEN`: eine Adresse (Route, optional mit Bedingung an die Suche oder an Daten, die der Router auflöst) führt auf eine andere Seite.
 *   Die Adresse wird ersetzt.
 * - `SUCH_ALIASE`: ein früherer Suchparameter gilt für einen heutigen (`bereich=` für `tab=`); die Adresse bleibt. Die frühere `ansicht=` der
 *   Beteiligung übersetzt ihre Weiterleitung in die Unternehmensakte.
 * - `ORT_UMSCHREIBUNGEN` und `ALTE_ORTE`: frühere Reiterkennungen der Beteiligung gelten für Ort und Sicht von heute.
 *
 * Die Frühere-Suchparameter (`SUCH_ALIASE`) und die Vorprüfung, ob eine Weiterleitung gelten kann, stehen in `weiterleitungen.sofort.ts`: Der Router
 * braucht sie beim Start, diese Tabelle lädt er erst, wenn eine Weiterleitung gelten kann.
 *
 * Suchparameter heißen hier wie im Router (deutsch); in der Adresszeile stehen die englischen Namen (`lib/url-suche.ts`).
 * Anmelde- und Rechteprüfungen des Routers sind keine Aliase und stehen nicht hier.
 */

export type Suche = Record<string, unknown>;

/** Ziel einer Weiterleitung in der Form der Router-Navigation. */
export interface Ziel {
  to: string;
  params?: Record<string, string>;
  search: Suche;
}

/** Was der Router der alten Adresse mitgibt: Pfadparameter, die geprüfte Suche, Stichtag und Wissensstand daraus und die Reiter mit eigener Seite (Erweiterungen). */
export interface Eingabe {
  params: Record<string, string>;
  search: Suche;
  zeit: { stichtag?: string; stand?: string };
  eigeneSeiten?: readonly { id: string; ziel: string }[];
  /**
   * Der Fonds, der für eine Adresse ohne Fonds im Pfad gilt: der aus `fondsId`, wenn die Person ihn sieht, sonst der zuletzt gewählte, sonst der
   * erste sichtbare (`lib/fonds.ts`). Ohne sichtbaren Fonds fehlt er.
   */
  fonds?: string;
  /**
   * Die Firma hinter einer früheren Adresse der Beteiligung oder Organisation, wie der Router sie aus den Daten auflöst (Beteiligung: Organisation und
   * Fonds; Organisation: nur, wenn der Kopf der Unternehmensakte sie als Firma liefert). Ohne Firma bleibt die Adresse.
   */
  firma?: { organisationId: string; fondsId?: string } | undefined;
}

export interface Weiterleitung {
  id: string;
  /** Kennung der Route (Router und Sitemap), deren alte Adresse weiterleitet. */
  von: string;
  /** Kennung der Zielroute; `erweiterung`, wenn die Seite einer Erweiterung das Ziel ist. */
  nach: string;
  /** Ziel der Weiterleitung oder `undefined`, wenn sie für diese Eingabe nicht gilt. */
  ziel: (e: Eingabe) => Ziel | undefined;
}

/** Die Suche ohne die genannten Parameter (der Fonds steht nach der Weiterleitung im Pfad). */
const ohne = (search: Suche, ...namen: string[]): Suche => Object.fromEntries(Object.entries(search).filter(([k]) => !namen.includes(k)));

/**
 * Früherer Reiter (`tab`) eines Fonds, der heute ein Bereich im Fonds ist. Der Fonds steht im Pfad oder (unter `/funds`) in `fondsId`; Stichtag und
 * Wissensstand bleiben, `mitTab` behält den Reiter als Abschnitt der Zielseite.
 */
function bereichImFonds(id: string, von: string, reiter: readonly string[], nach: string, mitTab = false): Weiterleitung {
  return {
    id,
    von,
    nach,
    ziel: ({ params, search, zeit }) => {
      const fonds = params.fundId ?? (typeof search.fondsId === "string" ? search.fondsId : undefined);
      const tab = typeof search.tab === "string" && reiter.includes(search.tab) ? search.tab : undefined;
      return fonds && tab ? { to: nach, params: { fundId: fonds }, search: { ...(mitTab ? { tab } : {}), ...zeit } } : undefined;
    },
  };
}

/**
 * Eine Liste, deren Fonds früher in der Suche stand (`/vouchers?fondsId=…`), liegt jetzt unter `/funds/$fundId/…`. Alle übrigen Parameter bleiben.
 * Ohne Fonds in der Suche gilt der zuletzt gewählte (wie früher auf der Seite selbst); ohne sichtbaren Fonds bleibt die alte Adresse und zeigt den Hinweis.
 */
function fondsListe(id: string, von: string, nach: string, frueher: readonly string[] = []): Weiterleitung {
  return {
    id,
    von,
    nach,
    // Frühere Schreibweisen (`frueher`) hat die Suche der alten Route schon in die heutigen übersetzt; sie fallen weg.
    ziel: ({ search, fonds }) => (fonds ? { to: nach, params: { fundId: fonds }, search: ohne(search, "fondsId", ...frueher) } : undefined),
  };
}

/**
 * Routen, deren Weiterleitung an Daten hängt, die der Router vorher auflöst (die Firma hinter Beteiligung oder Organisation, `Eingabe.firma`): Der Router
 * fragt die Tabelle mit aufgelöster Firma immer; ohne Firma gilt keine ihrer Regeln.
 */
export const DATEN_ADRESSEN: readonly string[] = ["/investments/$id", "/organizations/$id"];

/** Die frühere `ansicht=kennzahlen|esg` der Beteiligung als Ort und Sicht der Akte; ein `tab` geht vor. */
const ansichtAlsOrt = (search: Suche): Suche => {
  if (search.tab !== undefined || (search.ansicht !== "kennzahlen" && search.ansicht !== "esg")) return ohne(search, "ansicht");
  return { ...ohne(search, "ansicht"), tab: "kennzahlen", ...(search.ansicht === "esg" ? { unter: "esg" } : {}) };
};

export const WEITERLEITUNGEN: readonly Weiterleitung[] = [
  // Unternehmensakte (Entscheidung 529): die Beteiligung ist die Position eines Fonds in der Akte ihrer Firma; Ort, Sicht und Stichtag bleiben.
  {
    id: "beteiligung-akte",
    von: "/investments/$id",
    nach: "/companies/$organisationId",
    ziel: ({ search, firma }) => (firma?.fondsId ? { to: "/companies/$organisationId", params: { organisationId: firma.organisationId }, search: { fonds: firma.fondsId, ...ansichtAlsOrt(search) } } : undefined),
  },
  // Eine Organisation, die eine Firma ist, öffnet die Akte im Abschnitt, der dem früheren Ort entspricht (`ORGANISATION_ORTE`).
  {
    id: "organisation-akte",
    von: "/organizations/$id",
    nach: "/companies/$organisationId",
    ziel: ({ search, firma }) => (firma ? { to: "/companies/$organisationId", params: { organisationId: firma.organisationId }, search: { ...ohne(search, "tab", "unter"), ...organisationOrt(search) } } : undefined),
  },
  // Termine und Aufgaben der Person stehen auf Heute (Entscheidung 531): der frühere Reiter der Fondsübersicht und Kontakte › Heute führen direkt dorthin.
  {
    id: "fonds-termine",
    von: "/funds/$fundId/",
    nach: "/today",
    ziel: ({ search }) => (search.tab === "termine" ? { to: "/today", search: {} } : undefined),
  },
  {
    id: "kontakte-heute",
    von: "/contacts",
    nach: "/today",
    ziel: ({ search }) => (search.objekt === "heute" ? { to: "/today", search: {} } : undefined),
  },
  // Frühere Reiter der Fondsübersicht, die zur Fondsverwaltung gehören: direkt auf deren Bereiche im Fonds.
  bereichImFonds("fonds-reiter-kapital", "/funds/$fundId/", ["kapital"], "/funds/$fundId/capital"),
  bereichImFonds("fonds-reiter-dokumente", "/funds/$fundId/", ["dokumente"], "/funds/$fundId/documents"),
  bereichImFonds("fonds-reiter-stammdaten", "/funds/$fundId/", ["abgrenzung", "felder"], "/funds/$fundId/settings", true),
  // Bewertungsszenarien waren ein Reiter der Szenarien und sind eine eigene Seite der Planung (Entscheidung 576).
  bereichImFonds("szenarien-reiter-bewertung", "/funds/$fundId/scenarios", ["bewertung"], "/funds/$fundId/valuation-scenarios"),
  // Die Fondsverwaltung lag mit dem Fonds in der Suche unter `/funds` (`?fundId=…&tab=…`); jetzt hat jeder Bereich eine Adresse im Fonds.
  {
    id: "verwaltung-kapital",
    von: "/funds",
    nach: "/funds/$fundId/capital",
    ziel: ({ search, zeit }) =>
      typeof search.fondsId === "string" && search.tab === "kapital"
        ? { to: "/funds/$fundId/capital", params: { fundId: search.fondsId }, search: { ...zeit, ...(typeof search.bewegungId === "string" ? { bewegungId: search.bewegungId } : {}) } }
        : undefined,
  },
  bereichImFonds("verwaltung-investoren", "/funds", ["investoren"], "/funds/$fundId/investors"),
  bereichImFonds("verwaltung-dokumente", "/funds", ["dokumente"], "/funds/$fundId/documents"),
  {
    id: "verwaltung-stammdaten",
    von: "/funds",
    nach: "/funds/$fundId/settings",
    ziel: ({ search, zeit }) => {
      if (typeof search.fondsId !== "string") return undefined;
      const abschnitt = typeof search.tab === "string" && search.tab !== "stammdaten" ? { tab: search.tab } : {};
      return { to: "/funds/$fundId/settings", params: { fundId: search.fondsId }, search: { ...abschnitt, ...zeit } };
    },
  },
  // Die Deals hatten unter den Kontakten eine zweite Tabelle; heute ist sie die Darstellung „Liste“ im Dealflow (Entscheidung 530).
  {
    id: "kontakte-deals",
    von: "/contacts",
    nach: "/dealflow",
    ziel: ({ search }) =>
      search.objekt === "deal"
        ? {
            to: "/dealflow",
            search: {
              darstellung: "liste",
              ...Object.fromEntries(["liste", "ansicht", "suche"].flatMap((k) => (typeof search[k] === "string" ? [[k, search[k]]] : []))),
              ...(typeof search.datensatz === "string" ? { deal: search.datensatz } : {}),
            },
          }
        : undefined,
  },
  {
    id: "verwaltung-mail",
    von: "/administration/mail",
    nach: "/administration",
    ziel: () => ({ to: "/administration", search: { tab: "mail" } }),
  },
  fondsListe("belege-im-fonds", "/vouchers", "/funds/$fundId/vouchers"),
  fondsListe("zinslaeufe-im-fonds", "/interest-runs", "/funds/$fundId/interest-runs"),
  fondsListe("buchhaltung-im-fonds", "/accounting", "/funds/$fundId/accounting", ["bereich"]),
  // `/reports` ist heute die Liste über alle Fonds (Entscheidung 530); nur die frühere Adresse mit Fonds oder Reiter führt in den Fonds.
  {
    ...fondsListe("berichte-im-fonds", "/reports", "/funds/$fundId/reports"),
    ziel: (eingabe) => (eingabe.search.fondsId !== undefined || eingabe.search.tab !== undefined ? fondsListe("", "", "/funds/$fundId/reports").ziel(eingabe) : undefined),
  },
  fondsListe("berichtsvorlagen-im-fonds", "/reports/templates", "/funds/$fundId/reports/templates"),
  einstellungsBereich("einstellungen-benachrichtigungen", "benachrichtigungen", "/settings/notifications"),
  einstellungsBereich("einstellungen-kalender", "kalender", "/settings/calendar"),
  einstellungsBereich("einstellungen-darstellung", "darstellung", "/settings/display"),
  einstellungsBereich("einstellungen-sicherheit", "sicherheit", "/settings/security"),
  {
    id: "einstellungen-eigene-seite",
    von: "/settings/mailbox",
    nach: "erweiterung",
    ziel: ({ search, eigeneSeiten }) => {
      const seite = (eigeneSeiten ?? []).find((s) => s.id === search.tab);
      return seite ? { to: seite.ziel, search: typeof search.unter === "string" && search.unter ? { unter: search.unter } : {} } : undefined;
    },
  },
];

/**
 * Die persönlichen Einstellungen lagen als Reiter auf `/settings/mailbox` (`?tab=…`); jeder Bereich hat jetzt eine eigene Adresse. Die übrigen Parameter
 * bleiben (der Rücksprung der Anbieter nach der Anmeldung führt weiter auf `/settings/mailbox`, ohne `tab`).
 */
function einstellungsBereich(id: string, reiter: string, nach: string): Weiterleitung {
  return {
    id,
    von: "/settings/mailbox",
    nach,
    ziel: ({ search }) => (search.tab === reiter ? { to: nach, search: ohne(search, "tab", "unter") } : undefined),
  };
}

/**
 * Orte der früheren Seite einer Organisation (`tab`, `unter`) und ihr Abschnitt in der Unternehmensakte. Ohne `tab` galt der erste Ort (Kontakte).
 * Schlüssel `tab` oder `tab/unter`; ein unbekannter Ort führt zu den Kontakten.
 */
export const ORGANISATION_ORTE: Readonly<Record<string, Ort>> = {
  uebersicht: { tab: "kontakte" },
  "uebersicht/beziehungen": { tab: "kontakte", unter: "beziehungen" },
  engagement: { tab: "deals" },
  "engagement/deals": { tab: "deals" },
  "engagement/beteiligungen": { tab: "deals", unter: "beteiligungen" },
  "engagement/vehikel": { tab: "stammdaten", unter: "vehikel" },
  runden: { tab: "kapitaltabelle" },
  register: { tab: "kapitaltabelle", unter: "register" },
  aktivitaet: { tab: "kontakte", unter: "aktivitaeten" },
  "aktivitaet/aktivitaeten": { tab: "kontakte", unter: "aktivitaeten" },
  "aktivitaet/termine": { tab: "kontakte", unter: "termine" },
  aufgaben: { tab: "kontakte", unter: "aufgaben" },
  dokumente: { tab: "ablage", unter: "firmendokumente" },
  verknuepft: { tab: "ablage", unter: "verknuepft" },
};

function organisationOrt(search: Suche): Ort {
  const tab = typeof search.tab === "string" ? search.tab : "uebersicht";
  const unter = typeof search.unter === "string" ? search.unter : undefined;
  const ort = (unter && ORGANISATION_ORTE[`${tab}/${unter}`]) || ORGANISATION_ORTE[tab] || ORGANISATION_ORTE.uebersicht!;
  return { tab: ort.tab, ...(ort.unter ? { unter: ort.unter } : {}) };
}

/** Das Ziel der ersten Weiterleitung, die für diese Route und Eingabe gilt; `undefined`, wenn keine gilt. */
export function weiterleitungVon(route: string, e: Eingabe): Ziel | undefined {
  for (const w of WEITERLEITUNGEN) {
    if (w.von !== route) continue;
    const ziel = w.ziel(e);
    if (ziel) return ziel;
  }
  return undefined;
}

export { SUCH_ALIASE, suchAlias, type SuchAlias } from "./weiterleitungen.sofort";

export interface Ort {
  tab?: string | undefined;
  unter?: string | undefined;
}

/**
 * Frühere Reiterkennungen der Beteiligung, die immer gelten (vor der Suche nach dem Ort): Kapitaltabelle und Wasserfall lagen unter
 * Finanzierung, die Zusatzfelder hatten einen eigenen Reiter.
 */
export function ortUmschreiben(tab: string | undefined, unter: string | undefined): Ort | undefined {
  if (tab === "finanzierung" && (unter === "kapitaltabelle" || unter === "wasserfall")) return { tab: "kapitaltabelle", unter: unter === "kapitaltabelle" ? "anteile" : "wasserfall" };
  if (tab === "felder") return { tab: "stammdaten", unter: `felder-${unter ?? "beteiligung"}` };
  return undefined;
}

/** Ort und Sicht für frühere Reiter, wenn `tab` keinen Ort der Akte mehr nennt (und `unter` keinen anderen Ort bestimmt). */
export const ALTE_ORTE: Readonly<Record<string, readonly [ort: string, unter: string | undefined]>> = {
  finanzierung: ["kapitaltabelle", "runden"],
  unternehmen: ["kennzahlen", undefined],
  gremien: ["ablage", "gremien"],
  dokumente: ["ablage", "dokumente"],
  foerderung: ["stammdaten", "foerderung"],
};

/** Ort und Sicht für einen früheren Reiter; `undefined`, wenn der Reiter nicht in der Tabelle steht. */
export const alterOrt = (tab: string): readonly [ort: string, unter: string | undefined] | undefined => (Object.hasOwn(ALTE_ORTE, tab) ? ALTE_ORTE[tab] : undefined);
