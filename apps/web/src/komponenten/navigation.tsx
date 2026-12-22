import type { ReactNode } from "react";
import type { NavigateOptions } from "@tanstack/react-router";
import {
  AddressBookIcon,
  BellIcon,
  BookOpenIcon,
  BuildingsIcon,
  CalculatorIcon,
  CalendarCheckIcon,
  ListChecksIcon,
  ChartLineUpIcon,
  ChartPieSliceIcon,
  FileTextIcon,
  HouseIcon,
  KanbanIcon,
  ListMagnifyingGlassIcon,
  PaperPlaneTiltIcon,
  PercentIcon,
  ReceiptIcon,
  ScalesIcon,
  StackIcon,
  UploadSimpleIcon,
  UsersThreeIcon,
  VaultIcon,
  WalletIcon,
  IdentificationCardIcon,
  PresentationChartIcon,
  type NavStatus,
} from "@carraway/ui";
import { alle } from "../erweiterung";
import type { Ich } from "../api/anmeldung";
import type { Texte } from "../i18n";
import { darf, hatBereich, hatIrgendwoRolle } from "../lib/rechte";

/** Wo die Person gerade ist: Pfad, Reiter (`tab`) und der Eintrag der Fondswahl (`seite` unter `/funds`). */
export interface Ort {
  pfad: string;
  tab?: string | undefined;
  seite?: string | undefined;
}

/** Ein Eintrag der Seitenleiste: wohin er führt, wann er aktiv ist und welches Zeichen er trägt. */
export interface NavDefinition {
  id: string;
  label: string;
  icon: ReactNode;
  ziel: NavigateOptions;
  aktiv: (ort: Ort) => boolean;
  /** Anzahl hinter dem Namen (zum Beispiel Dokumente). */
  zaehler?: number | undefined;
  /** Stand als Punkt hinter dem Namen (zum Beispiel ein offener Schritt im Abschnitt einer Akte). */
  status?: NavStatus | undefined;
  /** Reiter des Ortes (für die Suche: „Planung · Reserven“). */
  reiter?: { id: string; label: string; ziel: NavigateOptions }[] | undefined;
}

export interface NavGruppeDefinition {
  id: string;
  /** Leer: Gruppe ohne Kopf (nicht einklappbar). */
  label: string;
  /** Fachgebiet über der Gruppe, wenn die Gruppe nur ein Teil davon ist (Finanzen in „Fonds und Investoren“); für die Krümel. */
  oben?: string | undefined;
  items: NavDefinition[];
}

export interface Brotkrume {
  label: string;
  ziel?: NavigateOptions;
}

/**
 * Kontext der Seitenleiste: global („Alle Fonds“), im Fonds oder im Objekt (Beteiligung, Deal, Organisation, Person). Global und im Fonds sind es dieselben
 * Einträge (Fachgebiete), nur die Ziele wechseln mit dem Fonds-Umschalter; im Objekt stehen oben ein Rückweg und der Kopf des Objekts.
 */
export interface Kontext {
  art: "global" | "fonds" | "objekt";
  zurueck?: { label: string; ziel: NavigateOptions };
  kopf?: { titel: string; untertitel?: string | undefined; titelSprache?: string | undefined; umschalter?: { label: string; aktuell: string; optionen: { id: string; label: string; ziel: NavigateOptions }[] } | undefined };
  gruppen: NavGruppeDefinition[];
  /** Brotkrumen vor dem aktiven Eintrag (im Objekt der Weg zum Objekt). */
  pfad: Brotkrume[];
  /** Vorsilbe der Befehle in der Suche (im Fonds dessen Name), damit gleiche Einträge beider Zustände unterscheidbar bleiben. */
  suchVorsilbe?: string | undefined;
}

/** Ein Eintrag der Hauptnavigation mit seinen Zielen in beiden Zuständen des Umschalters. */
interface Eintrag {
  id: string;
  label: string;
  icon: ReactNode;
  /** Bereich des Rechtemodells; leer: jede Rolle. */
  bereich: string;
  /** Weitere Bereiche, die alle vorausgesetzt sind, oder von denen einer reicht (Erweiterungen). */
  weitere?: readonly string[] | undefined;
  einerDer?: readonly string[] | undefined;
  /** Ziel unter „Alle Fonds“; ohne Angabe gibt es die Seite nur je Fonds und der Eintrag führt auf die Fondswahl. */
  gesamt?: NavigateOptions;
  /** Ziel im Fonds; ohne Angabe ist das Ziel in beiden Zuständen gleich (`gesamt`). */
  jeFonds?: (fondsId: string) => NavigateOptions;
  /** Aktiv in beiden Zuständen (Adressen über alle Fonds, je Fonds und die Fondswahl). */
  aktiv: (ort: Ort) => boolean;
  zaehler?: number | undefined;
  reiter?: (ziel: (unter: string, search?: Record<string, string>) => NavigateOptions) => { id: string; label: string; ziel: NavigateOptions }[] | undefined;
  /** Nur mit dieser Bedingung (zum Beispiel Datenübernahme ab Stufe Bearbeiter). */
  nur?: boolean;
}

/** Bereiche ohne Fonds (Kontakte, Dealflow, Daten): Sie gelten im Fonds wie unter „Alle Fonds“. */
const OHNE_FONDS = new Set(["kontakte", "dealflow", "daten"]);

interface Gruppe {
  id: string;
  label: string;
  oben?: string;
  eintraege: Eintrag[];
}

const imFonds = (pfad: string, unter: string) => new RegExp(`^/funds/[^/]+/${unter}(/|$)`).test(pfad);
const fondsWahl = (ort: Ort, id: string) => ort.pfad === "/funds" && ort.seite === id;
const unterFonds = (fondsId: string, unter: string, search: Record<string, string> = {}): NavigateOptions => ({ to: `/funds/$fundId/${unter}` as never, params: { fundId: fondsId } as never, search: search as never });

/**
 * Hauptnavigation nach Fachgebieten (Entscheidung 530): Portfolio, Fonds und Investoren (mit der Gruppe Finanzen), Beziehungen, Daten. `fondsId` ist der Fonds
 * des Umschalters (`null`: „Alle Fonds“). Ein Eintrag erscheint nur mit seinem Bereich: im Fonds an diesem Fonds, unter „Alle Fonds“ an irgendeinem.
 * Einträge, die es nur je Fonds gibt, führen unter „Alle Fonds“ auf die Fondswahl (`/funds?seite=<eintrag>`). Detailseiten bleiben flach.
 */
export function hauptNavigation(t: Texte, ich: Ich | undefined, fondsId: string | null, freigaben = 0, freigabeDatum?: string, heute = 0): NavGruppeDefinition[] {
  const hat = (bereich: string) => !bereich || (fondsId && !OHNE_FONDS.has(bereich) ? darf(ich, "betrachter", fondsId, bereich) : hatBereich(ich, bereich));
  const erweiterung = (gruppe: "portfolio" | "finanzen"): Eintrag[] =>
    alle("fondsReiter").filter((r) => (r.navGruppe ?? "portfolio") === gruppe).map((r) => {
      const Icon = r.icon ?? ChartLineUpIcon;
      return { id: r.id, label: r.label(t), icon: <Icon />, bereich: r.bereich ?? "", weitere: r.weitereBereiche, einerDer: r.einerDerBereiche, jeFonds: (f) => unterFonds(f, r.pfad), aktiv: (ort) => imFonds(ort.pfad, r.pfad) || fondsWahl(ort, r.id) };
    });
  const gruppen: Gruppe[] = [
    // Arbeit (Entscheidung 531): Einstiege über alle Bereiche, ohne Kopf über den Fachgebieten; Heute für jede Rolle.
    {
      id: "arbeit",
      label: "",
      eintraege: [
        { id: "heute", label: t.nav.heute, icon: <CalendarCheckIcon />, bereich: "", zaehler: heute || undefined, gesamt: { to: "/today" }, aktiv: ({ pfad }) => pfad === "/today" },
        // Quartal: mit einem der Bereiche der Stufen (Kennzahlen, Portfolio, Berichte, Meldewesen), unter „Alle Fonds“ wie im Fonds dieselbe Seite.
        { id: "quartal", label: t.nav.quartal, icon: <ListChecksIcon />, bereich: "", einerDer: ["kennzahlen", "portfolio", "berichte", "meldewesen"], gesamt: { to: "/quarter", search: {} }, aktiv: ({ pfad }) => pfad === "/quarter" },
      ],
    },
    {
      id: "portfolio",
      label: t.nav.gruppen.portfolio,
      eintraege: [
        { id: "uebersicht", label: t.fondsTabs.uebersicht, icon: <HouseIcon />, bereich: "portfolio", gesamt: { to: "/portfolio", search: {} }, jeFonds: (f) => ({ to: "/funds/$fundId", params: { fundId: f }, search: {} }), aktiv: ({ pfad }) => pfad === "/portfolio" || /^\/funds\/[^/]+\/?$/.test(pfad) },
        // Unternehmensakte: Liste der Firmen im Portfolio und die Akte je Firma (Entscheidung 529); im Fonds mit dem Fonds als Filter.
        { id: "unternehmen", label: t.nav.reiter.unternehmen, icon: <BuildingsIcon />, bereich: "portfolio", gesamt: { to: "/companies", search: {} }, jeFonds: (f) => ({ to: "/companies", search: { fondsId: f } }), aktiv: ({ pfad }) => pfad === "/companies" || pfad.startsWith("/companies/") },
        {
          id: "bewertungen", label: t.fondsTabs.bewertungsrunde, icon: <ScalesIcon />, bereich: "portfolio", zaehler: freigaben || undefined, gesamt: { to: "/valuations", search: {} },
          jeFonds: (f) => (freigabeDatum ? { to: "/funds/$fundId/valuation-round", params: { fundId: f }, search: { stichtag: freigabeDatum, freigabe: true } } : unterFonds(f, "valuation-round")),
          aktiv: ({ pfad }) => pfad === "/valuations" || imFonds(pfad, "valuation-round"),
        },
        { id: "kennzahlen", label: t.fondsTabs.kennzahlen, icon: <ChartLineUpIcon />, bereich: "kennzahlen", gesamt: { to: "/metric-requests", search: {} }, jeFonds: (f) => unterFonds(f, "metrics"), aktiv: ({ pfad }) => pfad === "/metric-requests" || imFonds(pfad, "metrics") },
        ...erweiterung("portfolio"),
        {
          id: "planung", label: t.nav.planung, icon: <ChartPieSliceIcon />, bereich: "portfolio", jeFonds: (f) => unterFonds(f, "scenarios"), aktiv: (ort) => imFonds(ort.pfad, "scenarios") || imFonds(ort.pfad, "valuation-scenarios") || imFonds(ort.pfad, "reserves") || fondsWahl(ort, "planung"),
          reiter: (ziel) => [
            { id: "szenarien", label: t.fondsTabs.szenarien, ziel: ziel("scenarios") },
            { id: "bewertungsszenarien", label: t.nav.detail.bewertungsszenarien, ziel: ziel("valuation-scenarios") },
            { id: "reserven", label: t.fondsTabs.reserven, ziel: ziel("reserves") },
          ],
        },
        { id: "zielfonds", label: t.fondsTabs.zielfonds, icon: <StackIcon />, bereich: "portfolio", jeFonds: (f) => unterFonds(f, "target-funds"), aktiv: (ort) => imFonds(ort.pfad, "target-funds") || fondsWahl(ort, "zielfonds") },
      ],
    },
    {
      id: "fonds",
      label: t.nav.gruppen.fonds,
      eintraege: [
        { id: "fonds", label: t.nav.fonds, icon: <VaultIcon />, bereich: "", gesamt: { to: "/funds", search: {} }, aktiv: (ort) => ort.pfad === "/funds" && !ort.seite },
        { id: "kapitalkonten", label: t.nav.investoren, icon: <WalletIcon />, bereich: "finanzen", jeFonds: (f) => unterFonds(f, "capital"), aktiv: (ort) => imFonds(ort.pfad, "capital") || imFonds(ort.pfad, "capital-source") || fondsWahl(ort, "kapitalkonten") },
        { id: "investoren", label: t.nav.reiter.zugaenge, icon: <UsersThreeIcon />, bereich: "fondsverwaltung", jeFonds: (f) => unterFonds(f, "investors"), aktiv: (ort) => imFonds(ort.pfad, "investors") || fondsWahl(ort, "investoren"),
          // Die Seite gibt es nur für Verwalter; ohne die Stufe führte der Eintrag bloß zu den Kapitalkonten.
          nur: darf(ich, "verwalter", fondsId, "fondsverwaltung") },
        { id: "berichte", label: t.nav.berichte, icon: <PresentationChartIcon />, bereich: "berichte", gesamt: { to: "/reports", search: {} }, jeFonds: (f) => unterFonds(f, "reports"), aktiv: ({ pfad }) => pfad === "/reports" || imFonds(pfad, "reports") || /^\/reports\/(?!templates$)[^/]+$/.test(pfad) },
        { id: "meldungen", label: t.nav.meldungen, icon: <PaperPlaneTiltIcon />, bereich: "meldewesen", gesamt: { to: "/filings", search: {} }, jeFonds: (f) => unterFonds(f, "filings"), aktiv: ({ pfad }) => pfad === "/filings" || imFonds(pfad, "filings") || pfad.startsWith("/filings/") },
        { id: "stammdaten", label: t.nav.stammdaten, icon: <IdentificationCardIcon />, bereich: "", jeFonds: (f) => unterFonds(f, "settings"), aktiv: (ort) => imFonds(ort.pfad, "settings") || fondsWahl(ort, "stammdaten") },
        { id: "dokumente", label: t.nav.dokumente, icon: <FileTextIcon />, bereich: "dokumente", gesamt: { to: "/documents", search: {} }, jeFonds: (f) => unterFonds(f, "documents"), aktiv: (ort) => ort.pfad === "/documents" || imFonds(ort.pfad, "documents") || fondsWahl(ort, "dokumente") },
      ],
    },
    {
      id: "finanzen",
      label: t.nav.gruppen.finanzen,
      oben: t.nav.gruppen.fonds,
      eintraege: [
        { id: "journal", label: t.nav.journal, icon: <BookOpenIcon />, bereich: "finanzen", jeFonds: (f) => unterFonds(f, "journal"), aktiv: (ort) => imFonds(ort.pfad, "journal") || fondsWahl(ort, "journal") },
        ...erweiterung("finanzen"),
        { id: "belege", label: t.nav.belege, icon: <ReceiptIcon />, bereich: "finanzen", jeFonds: (f) => unterFonds(f, "vouchers"), aktiv: (ort) => imFonds(ort.pfad, "vouchers") || ort.pfad.startsWith("/vouchers/") || fondsWahl(ort, "belege") },
        {
          id: "zinsen", label: t.nav.zinsen, icon: <PercentIcon />, bereich: "finanzen", jeFonds: (f) => unterFonds(f, "interest-runs"),
          aktiv: (ort) => imFonds(ort.pfad, "interest-runs") || ort.pfad.startsWith("/interest-runs/") || imFonds(ort.pfad, "interest") || fondsWahl(ort, "zinsen"),
          reiter: (ziel) => (fondsId && darf(ich, "betrachter", fondsId, "portfolio") ? [{ id: "zinslaeufe", label: t.nav.zinslaeufe, ziel: ziel("interest-runs") }, { id: "zinsstand", label: t.nav.zinsstand, ziel: ziel("interest") }] : undefined),
        },
        {
          id: "buchhaltung", label: t.nav.buchhaltung, icon: <CalculatorIcon />, bereich: "finanzen", jeFonds: (f) => unterFonds(f, "accounting"), aktiv: (ort) => imFonds(ort.pfad, "accounting") || fondsWahl(ort, "buchhaltung"),
          reiter: (ziel) => (["saldenlisten", "export", "auswertung", "einstellungen"] as const).map((id) => ({
            id,
            label: t.nav.reiter[id === "export" ? "buchungsexport" : id === "auswertung" ? "auswertungen" : id],
            ziel: ziel("accounting", id === "saldenlisten" ? {} : { tab: id }),
          })),
        },
      ],
    },
    {
      id: "beziehungen",
      label: t.nav.gruppen.beziehungen,
      eintraege: [
        {
          id: "dealflow", label: t.nav.dealflow, icon: <KanbanIcon />, bereich: "dealflow", gesamt: { to: "/dealflow" },
          aktiv: ({ pfad }) => pfad.startsWith("/dealflow") || pfad.startsWith("/deals") || pfad.startsWith("/decision-proposals"),
          reiter: () => [
            { id: "pipeline", label: t.nav.reiter.pipeline, ziel: { to: "/dealflow", search: {} } },
            { id: "liste", label: t.nav.reiter.dealListe, ziel: { to: "/dealflow", search: { darstellung: "liste" } } },
            { id: "meine", label: t.nav.reiter.meineDeals, ziel: { to: "/dealflow", search: { bereich: "meine" } } },
            { id: "eingang", label: t.nav.reiter.ohneZuordnung, ziel: { to: "/dealflow", search: { bereich: "eingang" } } },
            { id: "beschluesse", label: t.nav.detail.beschlussvorlagen, ziel: { to: "/decision-proposals", search: {} } },
            { id: "auswertung", label: t.nav.detail.auswertung, ziel: { to: "/dealflow/analytics", search: {} } },
          ],
        },
        {
          id: "kontakte", label: t.nav.kontakte, icon: <AddressBookIcon />, bereich: "kontakte", gesamt: { to: "/contacts" },
          aktiv: ({ pfad }) => pfad.startsWith("/contacts") || pfad.startsWith("/people") || pfad.startsWith("/organizations"),
          reiter: () => [
            { id: "unternehmen", label: t.nav.reiter.unternehmen, ziel: { to: "/contacts", search: {} } },
            { id: "personen", label: t.nav.reiter.personen, ziel: { to: "/contacts", search: { objekt: "person" } } },
          ],
        },
        { id: "wiedervorlagen", label: t.nav.detail.wiedervorlagen, icon: <BellIcon />, bereich: "kontakte", gesamt: { to: "/follow-ups", search: {} }, aktiv: ({ pfad }) => pfad.startsWith("/follow-ups") },
      ],
    },
    {
      id: "daten",
      label: t.nav.gruppen.daten,
      eintraege: [
        { id: "import", label: t.nav.import, icon: <UploadSimpleIcon />, bereich: "daten", gesamt: { to: "/import" }, aktiv: ({ pfad }) => pfad.startsWith("/import"), nur: Boolean(ich && hatIrgendwoRolle(ich, "bearbeiter")) },
        { id: "register", label: t.nav.register, icon: <ListMagnifyingGlassIcon />, bereich: "kontakte", gesamt: { to: "/register" }, aktiv: ({ pfad }) => pfad.startsWith("/register") },
      ],
    },
  ];
  const zeigen = (e: Eintrag) => e.nur !== false && hat(e.bereich) && (e.weitere ?? []).every(hat) && (!e.einerDer || e.einerDer.some(hat));
  return gruppen
    .map((g) => ({
      id: g.id,
      label: g.label,
      oben: g.oben,
      items: g.eintraege.filter(zeigen).map((e): NavDefinition => {
        const ziel = fondsId && e.jeFonds ? e.jeFonds(fondsId) : (e.gesamt ?? { to: "/funds", search: { seite: e.id } as never });
        const reiterZiel = (unter: string, search: Record<string, string> = {}) => (fondsId ? unterFonds(fondsId, unter, search) : ziel);
        // Reiter von Seiten, die es nur je Fonds gibt, stehen nur im Fonds (unter „Alle Fonds“ führte jeder auf dieselbe Fondswahl).
        const reiter = fondsId || e.gesamt ? e.reiter?.(reiterZiel) : undefined;
        return { id: e.id, label: e.label, icon: e.icon, ziel, aktiv: e.aktiv, zaehler: e.zaehler, reiter };
      }),
    }))
    .filter((g) => g.items.length > 0);
}

/** Seiten unterhalb eines Eintrags, in der Reihenfolge der Prüfung (die längere Vorsilbe zuerst). */
const DETAILS: [RegExp, keyof Texte["nav"]["detail"]][] = [
  [/^\/organizations\//, "organisation"],
  [/^\/deals\//, "deal"],
  [/^\/people\//, "person"],
  [/^\/funds\/[^/]+\/reports\/templates/, "vorlagen"],
  [/^\/reports\/[^/]+/, "bericht"],
  [/^\/vouchers\/[^/]+/, "beleg"],
  [/^\/interest-runs\/[^/]+/, "zinslauf"],
  [/^\/filings\/[^/]+/, "meldelauf"],
  [/^\/funds\/[^/]+\/capital-source\//, "herkunft"],
  [/^\/import\/[^/]+/, "uebernahme"],
  [/^\/documents\//, "dokument"],
  [/^\/dealflow\/analytics/, "auswertung"],
  [/^\/decision-proposals/, "beschlussvorlagen"],
  [/^\/contacts\/import/, "kontaktImport"],
  [/^\/funds\/[^/]+\/valuation-scenarios/, "bewertungsszenarien"],
  [/^\/funds\/[^/]+\/reserves/, "reserven"],
];

/**
 * Pfad zur aktuellen Seite für die Kopfzeile, nach der Heimat der Seite: „Fachgebiet / Gruppe / Eintrag / Seite“ (Entscheidung
 * 530). Der Eintrag ist ein Link, wenn die Seite darunter liegt. Im Objekt steht davor der Weg zum Objekt, dahinter nur der aktive Ort.
 */
export function brotkruemel(t: Texte, ort: Ort, kontext: Kontext): Brotkrume[] {
  // Konto: Einstellungen melden ihre Krümel selbst an (`useKruemel`), das hier ist der Stand vor dem ersten Zeichnen.
  if (ort.pfad.startsWith("/settings")) return [{ label: t.konto.beschriftung }, { label: t.nav.einstellungen }];
  const kette: Brotkrume[] = [...kontext.pfad];
  for (const g of kontext.gruppen) {
    const eintrag = g.items.find((i) => i.aktiv(ort));
    if (!eintrag) continue;
    if (kontext.art === "objekt") return [...kette, { label: eintrag.label }];
    const detail = DETAILS.find(([muster]) => muster.test(ort.pfad))?.[1];
    if (g.oben) kette.push({ label: g.oben });
    if (g.label) kette.push({ label: g.label });
    if (detail) kette.push({ label: eintrag.label, ziel: eintrag.ziel }, { label: t.nav.detail[detail] });
    else kette.push({ label: eintrag.label });
    return kette;
  }
  const detail = DETAILS.find(([muster]) => muster.test(ort.pfad))?.[1];
  return detail ? [...kette, { label: t.nav.detail[detail] }] : kette;
}

/**
 * Ziele der Leiste und ihrer Reiter als flache Liste für die Suche (⌘K), mit dem Zusammenhang im Namen („Finanzen · Belege“,
 * „Planung · Reserven“); keine Aktionen.
 */
export function leistenZiele(kontext: Kontext): { schluessel: string; label: string; ziel: NavigateOptions }[] {
  const vor = kontext.suchVorsilbe ?? (kontext.kopf?.titel ? kontext.kopf.titel : "");
  const mit = (text: string) => (vor ? `${vor} · ${text}` : text);
  return kontext.gruppen.flatMap((g) =>
    g.items.flatMap((i) => [
      { schluessel: `${kontext.art}-${i.id}`, label: mit(`${g.label ? `${g.label} · ` : ""}${i.label}`), ziel: i.ziel },
      ...(i.reiter ?? []).map((r) => ({ schluessel: `${kontext.art}-${i.id}-${r.id}`, label: mit(`${i.label} · ${r.label}`), ziel: r.ziel })),
    ]),
  );
}
