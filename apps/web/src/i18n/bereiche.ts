import type { Sprache } from "@carraway/ui";
import { alle } from "../erweiterung";

/**
 * Die großen Wörterbücher je Bereich. Der Rahmen (`kern.de.ts`, `kern.en.ts`) enthält nur, was Start, Anmeldung und Navigation brauchen; ein
 * Bereich (ein oder mehrere Abschnitte der ersten Ebene von `Texte`) kommt als eigenes Paket mit der Seite, die ihn braucht: Der Router lädt die Bereiche
 * einer Adresse vor dem Zeichnen (`bereicheFuerPfad`), damit nie Schlüssel statt Texte aufblitzen. Wer doch einen noch nicht geladenen Bereich liest, hält
 * die Darstellung an (Suspense), bis er da ist.
 */
export const BEREICHE = [
  "buchhaltung",
  "datenuebernahme",
  "dokumente",
  "fondsStamm",
  "kennzahlen",
  "mail",
  "melde",
  "register",
  "szenarien",
  "verwaltung",
  "berichte",
  "runden",
  "instrumente",
  "kontaktimport",
  "journal",
  "stamm",
  "konto",
  "crm",
  "zusatz",
  "waehrung",
  "onboarding",
  "arbeit",
  "fehlertexte",
] as const;
export type Bereich = (typeof BEREICHE)[number];

/** Ein geladener Bereich: seine Abschnitte und Fehlertexte (kommen in `fehler`; nur der Bereich `fehlertexte` bringt welche). */
export interface Paket {
  abschnitte: Record<string, object>;
  fehler?: Record<string, string>;
}

type Lader = Record<Sprache, () => Promise<Paket>>;

/** Welche Abschnitte der ersten Ebene von `Texte` ein Bereich liefert (für die Hülle, die einen fehlenden Abschnitt erkennt). */
export const ABSCHNITTE: Record<Bereich, readonly string[]> = {
  buchhaltung: ["buchhaltung"],
  datenuebernahme: ["datenuebernahme"],
  dokumente: ["dokumente"],
  fondsStamm: ["fondsStamm"],
  kennzahlen: ["kennzahlen"],
  mail: ["mail"],
  melde: ["melde"],
  register: ["register"],
  szenarien: ["szenarien"],
  verwaltung: ["verwaltung"],
  berichte: ["bericht", "vorlagen", "berichte"],
  runden: ["finanzierungsrunden", "runde", "wasserfall", "kapital", "uebertragung", "mitarbeiter", "bewertungen"],
  instrumente: ["zinslauf", "zinslaeufe", "inst", "zinsmethode", "zinsperiode", "massgeblich", "vorgangForm", "stornoForm", "konditionForm", "instrumentForm", "trancheForm", "instrumenteAbschnitt", "zinsenAbschnitt", "fondsZinsen", "erfuelltForm", "ueberschussForm", "forderungForm", "wandlungForm", "optionsschein", "verkaufForm", "verzicht", "verkaufStorno", "anpassungForm", "insolvenzForm", "geplanteBeteiligung", "abgrenzung"],
  kontaktimport: ["kontaktimport", "zusammenfuehren"],
  journal: ["journal"],
  konto: ["anmeldung", "zweiFaktor", "passwort", "einrichtung"],
  stamm: ["fondsVerwaltung", "tabs", "rundenRolle", "organisationArt", "beteiligungStatus", "aktivitaetArt", "beschlussErgebnis", "dealStatus", "foerderSchluessel", "person", "personForm", "aktivitaetForm", "aktivitaeten", "bewertungMethode", "kontaktRolle", "vorgangArt", "absage", "rechte", "dealPhase", "instrument", "auswahl", "kontakte", "beteiligung", "portfolio", "bewegungen", "deal", "auswertungPlus", "auswertung", "beschlussvorlagen", "beziehungen", "dealflow", "organisation", "organisationForm", "neuerDeal", "beschlussvorschlag", "uebernahme", "rollen", "beschlussForm", "personDubletten", "dubletten", "gremien", "zeitlinie"],
  crm: ["crm"],
  zusatz: ["zusatzfelder"],
  waehrung: ["waehrung"],
  onboarding: ["onboarding"],
  arbeit: ["arbeit"],
  fehlertexte: [],
};

export const BEREICH_LADER: Record<Bereich, Lader> = {
  buchhaltung: {
    de: () => import("./buchhaltung").then((m) => ({ abschnitte: { buchhaltung: m.buchhaltungDe } })),
    en: () => import("./buchhaltung.en").then((m) => ({ abschnitte: { buchhaltung: m.buchhaltungEn } })),
  },
  datenuebernahme: {
    de: () => import("./datenuebernahme").then((m) => ({ abschnitte: { datenuebernahme: m.datenuebernahmeDe } })),
    en: () => import("./datenuebernahme.en").then((m) => ({ abschnitte: { datenuebernahme: m.datenuebernahmeEn } })),
  },
  dokumente: {
    de: () => import("./dokumente").then((m) => ({ abschnitte: { dokumente: m.dokumenteDe } })),
    en: () => import("./dokumente.en").then((m) => ({ abschnitte: { dokumente: m.dokumenteEn } })),
  },
  fondsStamm: {
    de: () => import("./bereich.fonds-stamm").then((m) => ({ abschnitte: { fondsStamm: m.fondsStammDe } })),
    en: () => import("./bereich.fonds-stamm.en").then((m) => ({ abschnitte: { fondsStamm: m.fondsStammEn } })),
  },
  kennzahlen: {
    de: () => import("./kennzahlen").then((m) => ({ abschnitte: { kennzahlen: m.kennzahlenDe } })),
    en: () => import("./kennzahlen.en").then((m) => ({ abschnitte: { kennzahlen: m.kennzahlenEn } })),
  },
  mail: {
    de: () => import("./mail").then((m) => ({ abschnitte: { mail: m.mailDe } })),
    en: () => import("./mail.en").then((m) => ({ abschnitte: { mail: m.mailEn } })),
  },
  melde: {
    de: () => import("./melde").then((m) => ({ abschnitte: { melde: m.meldeDe } })),
    en: () => import("./melde.en").then((m) => ({ abschnitte: { melde: m.meldeEn } })),
  },
  register: {
    de: () => import("./register").then((m) => ({ abschnitte: { register: m.registerDe } })),
    en: () => import("./register.en").then((m) => ({ abschnitte: { register: m.registerEn } })),
  },
  szenarien: {
    de: () => import("./szenarien").then((m) => ({ abschnitte: { szenarien: m.szenarienDe } })),
    en: () => import("./szenarien.en").then((m) => ({ abschnitte: { szenarien: m.szenarienEn } })),
  },
  verwaltung: {
    de: () => import("./verwaltung").then((m) => ({ abschnitte: { verwaltung: m.verwaltungDe } })),
    en: () => import("./verwaltung.en").then((m) => ({ abschnitte: { verwaltung: m.verwaltungEn } })),
  },
  berichte: {
    de: () => import("./bereich.berichte").then((m) => ({ abschnitte: m.berichteBereichDe })),
    en: () => import("./bereich.berichte.en").then((m) => ({ abschnitte: m.berichteBereichEn })),
  },
  runden: {
    de: () => import("./bereich.runden").then((m) => ({ abschnitte: m.rundenBereichDe })),
    en: () => import("./bereich.runden.en").then((m) => ({ abschnitte: m.rundenBereichEn })),
  },
  instrumente: {
    de: () => import("./bereich.instrumente").then((m) => ({ abschnitte: m.instrumenteBereichDe })),
    en: () => import("./bereich.instrumente.en").then((m) => ({ abschnitte: m.instrumenteBereichEn })),
  },
  kontaktimport: {
    de: () => import("./bereich.kontaktimport").then((m) => ({ abschnitte: m.kontaktimportBereichDe })),
    en: () => import("./bereich.kontaktimport.en").then((m) => ({ abschnitte: m.kontaktimportBereichEn })),
  },
  journal: {
    de: () => import("./bereich.journal").then((m) => ({ abschnitte: m.journalBereichDe })),
    en: () => import("./bereich.journal.en").then((m) => ({ abschnitte: m.journalBereichEn })),
  },
  konto: {
    de: () => import("./bereich.konto").then((m) => ({ abschnitte: m.kontoBereichDe })),
    en: () => import("./bereich.konto.en").then((m) => ({ abschnitte: m.kontoBereichEn })),
  },
  stamm: {
    de: () => import("./bereich.stamm").then((m) => ({ abschnitte: m.stammBereichDe })),
    en: () => import("./bereich.stamm.en").then((m) => ({ abschnitte: m.stammBereichEn })),
  },
  crm: {
    de: () => import("./bereich.crm").then((m) => ({ abschnitte: m.crmBereichDe })),
    en: () => import("./bereich.crm.en").then((m) => ({ abschnitte: m.crmBereichEn })),
  },
  zusatz: {
    de: () => import("./bereich.zusatz").then((m) => ({ abschnitte: m.zusatzBereichDe })),
    en: () => import("./bereich.zusatz.en").then((m) => ({ abschnitte: m.zusatzBereichEn })),
  },
  onboarding: {
    de: () => import("./bereich.onboarding").then((m) => ({ abschnitte: m.onboardingBereichDe })),
    en: () => import("./bereich.onboarding.en").then((m) => ({ abschnitte: m.onboardingBereichEn })),
  },
  waehrung: {
    de: () => import("./bereich.waehrung").then((m) => ({ abschnitte: m.waehrungBereichDe })),
    en: () => import("./bereich.waehrung.en").then((m) => ({ abschnitte: m.waehrungBereichEn })),
  },
  arbeit: {
    de: () => import("./bereich.arbeit").then((m) => ({ abschnitte: m.arbeitBereichDe })),
    en: () => import("./bereich.arbeit.en").then((m) => ({ abschnitte: m.arbeitBereichEn })),
  },
  // Alle Fehlertexte der API außerhalb des Rahmens: die allgemeinen und die der Bereiche (in eigenen kleinen Modulen, ohne die Bereichs-Wörterbücher).
  fehlertexte: {
    de: () =>
      Promise.all([import("./fehlertexte"), import("./fehler.buchhaltung"), import("./fehler.crm"), import("./fehler.dokumente"), import("./fehler.mail"), import("./fehler.register"), import("./fehler.szenarien"), import("./fehler.waehrung")]).then(
        ([allgemein, buchhaltung, crm, dokumente, mail, register, szenarien, waehrung]) => ({
          abschnitte: {},
          fehler: { ...crm.crmFehlerDe, ...buchhaltung.buchhaltungFehlerDe, ...allgemein.fehlertexteDe, ...dokumente.dokumenteFehlerDe, ...mail.mailFehlerDe, ...register.registerFehlerDe, ...szenarien.szenarienFehlerDe, ...waehrung.waehrungFehlerDe },
        }),
      ),
    en: () =>
      Promise.all([import("./fehlertexte.en"), import("./fehler.buchhaltung.en"), import("./fehler.crm.en"), import("./fehler.dokumente.en"), import("./fehler.mail.en"), import("./fehler.register.en"), import("./fehler.szenarien.en"), import("./fehler.waehrung.en")]).then(
        ([allgemein, buchhaltung, crm, dokumente, mail, register, szenarien, waehrung]) => ({
          abschnitte: {},
          fehler: { ...crm.crmFehlerEn, ...buchhaltung.buchhaltungFehlerEn, ...allgemein.fehlertexteEn, ...dokumente.dokumenteFehlerEn, ...mail.mailFehlerEn, ...register.registerFehlerEn, ...szenarien.szenarienFehlerEn, ...waehrung.waehrungFehlerEn },
        }),
      ),
  },
};

/**
 * Name eines Bereichs: einer des Kerns oder ein Textbereich einer Erweiterung (`erweiterung.ts`, Punkt `texte`). Die Erweiterungen bringen ihre
 * Wörterbücher selbst mit; der Kern kennt nur ihre Namen zur Laufzeit.
 */
export type BereichName = Bereich | (string & {});

/** Lader eines Bereichs (Kern oder Erweiterung); `undefined` für unbekannte Namen. */
export function laderFuer(bereich: BereichName): Lader | undefined {
  if ((BEREICHE as readonly string[]).includes(bereich)) return BEREICH_LADER[bereich as Bereich];
  const zusatz = alle("texte").find((t) => t.name === bereich);
  return zusatz ? { de: () => zusatz.lader.de().then((abschnitte) => ({ abschnitte })), en: () => zusatz.lader.en().then((abschnitte) => ({ abschnitte })) } : undefined;
}

/** Der Bereich, der einen Abschnitt der ersten Ebene liefert (`null`, wenn der Abschnitt zum Rahmen gehört). */
const BEREICH_VON_ABSCHNITT = new Map<string, Bereich>(BEREICHE.flatMap((b) => ABSCHNITTE[b].map((a): [string, Bereich] => [a, b])));
export const bereichVonAbschnitt = (name: string): BereichName | null => BEREICH_VON_ABSCHNITT.get(name) ?? alle("texte").find((t) => t.abschnitte.includes(name))?.name ?? null;

/**
 * Welche Bereiche eine Seite braucht, samt der Dialoge, die sie öffnen kann. Ermittelt aus den Importen der Seiten (jeder Abschnitt, der in der Seite oder
 * ihren Bausteinen gelesen wird); `bereiche.test.ts` rendert die Seiten ohne vorab geladene Bereiche und meldet jeden, der nachgeladen werden musste.
 */
const SEITEN: [RegExp, readonly Bereich[]][] = [
  [/^\/(sign-in|setup|forgot-password|set-password|change-password|two-factor-setup)\/?$/, ["konto"]],
  [/^\/dealflow\/?$/, ["crm", "stamm"]],
  [/^\/(dealflow\/analytics|decision-proposals|follow-ups|companies)\/?$/, ["stamm"]],
  // Fondsliste und Fondsverwaltung je Bereich im Fonds (früher `/funds?fundId=…&tab=…`).
  [/^\/funds(\/[^/]+\/(settings|capital|investors|documents))?\/?$/, ["buchhaltung", "journal", "fondsStamm", "stamm", "instrumente", "runden", "dokumente", "zusatz", "verwaltung", "konto", "mail", "berichte"]],
  [/^\/funds\/[^/]+\/?$/, ["berichte", "crm", "dokumente", "instrumente", "kennzahlen", "mail", "melde", "runden", "szenarien", "stamm", "waehrung", "zusatz"]],
  [/^\/funds\/[^/]+\/capital-source(\/[^/]+){3}\/?$/, ["runden", "stamm"]],
  [/^\/funds\/[^/]+\/metrics\/?$/, ["kennzahlen", "mail", "stamm"]],
  [/^\/funds\/[^/]+\/filings\/?$/, ["melde", "stamm"]],
  [/^\/filings\/[^/]+\/?$/, ["instrumente", "kennzahlen", "melde", "stamm"]],
  [/^\/funds\/[^/]+\/(valuation-)?scenarios\/?$/, ["kennzahlen", "runden", "szenarien", "stamm"]],
  [/^\/funds\/[^/]+\/reserves\/?$/, ["runden", "szenarien", "stamm"]],
  [/^\/funds\/[^/]+\/interest\/?$/, ["instrumente", "stamm"]],
  [/^\/funds\/[^/]+\/valuation-round\/?$/, ["instrumente", "kennzahlen", "mail", "runden", "stamm"]],
  [/^\/funds\/[^/]+\/target-funds\/?$/, ["stamm", "waehrung"]],
  [/^\/portfolio\/?$/, ["stamm", "waehrung"]],
  // Arbeit (Entscheidung 531): Heute mit der Einrichtungsliste.
  // Heute ist die Startseite: die Grundtexte (stamm) braucht fast jede nächste Seite und die Suche.
  // Der gewählte Vorgang steht sofort daneben und ist meist eine Freigabe (runden).
  [/^\/today\/?$/, ["arbeit", "onboarding", "runden", "stamm"]],
  // Das Feld je Unternehmen zeigt schon beim Öffnen Schritte aus Bewertungen und Kennzahlen.
  [/^\/quarter\/?$/, ["arbeit", "kennzahlen", "runden", "stamm"]],
  // Listen über alle Fonds (Entscheidung 530); `/reports` steht weiter unten bei den Berichten.
  [/^\/valuations\/?$/, ["stamm"]],
  [/^\/metric-requests\/?$/, ["kennzahlen", "stamm"]],
  [/^\/filings\/?$/, ["melde", "stamm"]],
  [/^\/funds\/[^/]+\/journal\/?$/, ["buchhaltung", "instrumente", "journal", "stamm"]],
  [/^\/organizations\/[^/]+\/?$/, ["crm", "dokumente", "kontaktimport", "mail", "register", "runden", "stamm"]],
  [/^\/deals\/[^/]+\/?$/, ["crm", "dokumente", "mail", "runden", "stamm"]],
  [/^\/register\/?$/, ["register", "stamm"]],
  [/^\/contacts\/?$/, ["crm", "kontaktimport", "mail", "stamm"]],
  [/^\/people\/[^/]+\/?$/, ["crm", "kontaktimport", "mail", "stamm"]],
  [/^\/contacts\/import\/?$/, ["kontaktimport", "stamm"]],
  [/^\/contacts\/suggestions\/?$/, ["crm", "mail", "stamm"]],
  // Akte der Beteiligung und Unternehmensakte (Abschnitte der Position und der Organisation).
  [/^\/(investments|companies)\/[^/]+\/?$/, ["buchhaltung", "crm", "dokumente", "instrumente", "kennzahlen", "kontaktimport", "mail", "register", "runden", "stamm", "waehrung", "zusatz"]],
  [/^\/documents\/[^/]+\/?$/, ["dokumente", "runden", "stamm"]],
  [/^\/documents\/?$/, ["dokumente"]],
  // Listen eines Fonds: heute unter /funds/$fundId/…, die frühere Adresse ohne Fonds leitet dorthin.
  [/^\/(funds\/[^/]+\/)?reports\/?$/, ["berichte", "stamm"]],
  [/^\/(funds\/[^/]+\/)?reports\/templates\/?$/, ["berichte", "kennzahlen", "stamm"]],
  [/^\/reports\/[^/]+\/?$/, ["berichte", "stamm"]],
  [/^\/(funds\/[^/]+\/)?interest-runs\/?$/, ["instrumente", "stamm"]],
  [/^\/interest-runs\/[^/]+\/?$/, ["buchhaltung", "instrumente", "stamm"]],
  [/^\/((funds\/[^/]+\/)?vouchers|vouchers\/[^/]+)\/?$/, ["buchhaltung", "stamm"]],
  [/^\/(funds\/[^/]+\/)?accounting\/?$/, ["buchhaltung", "journal", "melde", "stamm"]],
  [/^\/import(\/[^/]+)?\/?$/, ["datenuebernahme", "stamm"]],
  [/^\/settings\/(notifications|mailbox|calendar|display|security)\/?$/, ["berichte", "konto", "mail", "stamm"]],
  [/^\/administration\/?$/, ["datenuebernahme", "kennzahlen", "konto", "mail", "melde", "verwaltung", "stamm", "waehrung", "runden"]],
];

/** Seiten ohne Anmeldung: Sie brauchen nur den Rahmen, die Fehlertexte der übrigen Seiten kommen erst nach der Anmeldung. */
const OHNE_ANMELDUNG = /^\/(sign-in|setup|forgot-password|set-password|change-password|two-factor-setup)\/?$/;

/** Bereiche, die der Rahmen und die Seite zur Adresse brauchen (für unbekannte Adressen nur die Fehlertexte), samt Textbereichen der Erweiterungen. */
export function bereicheFuerPfad(pfad: string): readonly BereichName[] {
  const seite: BereichName[] = [...(SEITEN.find(([muster]) => muster.test(pfad))?.[1] ?? [])];
  for (const t of alle("texte")) {
    for (const k of t.kernBereiche ?? []) if (k.muster.test(pfad)) for (const b of k.bereiche) if (!seite.includes(b)) seite.push(b);
    if (t.seiten.some((muster) => muster.test(pfad))) seite.push(t.name);
  }
  if (OHNE_ANMELDUNG.test(pfad)) return seite;
  // Die Einrichtungsliste sitzt im Rahmen der angemeldeten Anwendung und erscheint auf jeder Seite.
  if (!seite.includes("onboarding")) seite.push("onboarding");
  return [...seite, "fehlertexte"];
}
