import { titelAus } from "./titel";

/**
 * Titel im Browser-Tab an einer Stelle für alle Seiten: Name der Seite aus der Tabelle, Reiter und Datensatz aus dem, was die Seite zeigt.
 * `datensatz`: Die Seite zeigt einen Datensatz; dessen Name (Überschrift der Seite) steht im Titel, der Name hier nennt die Art.
 */
export interface SeitenName {
  de: string;
  en: string;
  datensatz?: boolean;
}

const s = (de: string, en: string): SeitenName => ({ de, en });
const d = (de: string, en: string): SeitenName => ({ de, en, datensatz: true });

/** Seiten des Kerns nach der Kennung der Route (`sitemap.ts`); Erweiterungen bringen ihre eigenen mit (`erweiterung.ts`, `seitentitel`). */
export const SEITENNAMEN: Readonly<Record<string, SeitenName>> = {
  "/$": s("Seite nicht gefunden", "Page not found"),
  "/sign-in": s("Anmelden", "Sign in"),
  "/setup": s("Einrichtung", "Setup"),
  "/forgot-password": s("Passwort vergessen", "Forgot password"),
  "/set-password": s("Passwort festlegen", "Set password"),
  "/change-password": s("Passwort ändern", "Change password"),
  "/two-factor-setup": s("Zweiten Faktor einrichten", "Set up second factor"),
  "/portal-notice": s("Portalzugang", "Portal access"),
  "/today": s("Heute", "Today"),
  "/quarter": s("Quartal", "Quarter"),
  "/funds": s("Fonds", "Funds"),
  "/portfolio": s("Portfolio", "Portfolio"),
  "/valuations": s("Bewertungen aller Fonds", "Valuations of all funds"),
  "/metric-requests": s("Kennzahlenabfragen aller Fonds", "Metric requests of all funds"),
  "/filings": s("Meldungen aller Fonds", "Reports to funders of all funds"),
  "/funds/$fundId/": s("Übersicht", "Overview"),
  "/funds/$fundId/metrics": s("Kennzahlenabfragen", "Metric requests"),
  "/funds/$fundId/scenarios": s("Szenarien", "Scenarios"),
  "/funds/$fundId/valuation-scenarios": s("Bewertungsszenarien", "Valuation scenarios"),
  "/funds/$fundId/reserves": s("Reserven", "Reserves"),
  "/funds/$fundId/interest": s("Zinsstand", "Interest status"),
  "/funds/$fundId/valuation-round": s("Bewertungen", "Valuations"),
  "/funds/$fundId/target-funds": s("Zielfonds", "Target funds"),
  "/funds/$fundId/vouchers": s("Belege", "Vouchers"),
  "/funds/$fundId/interest-runs": s("Zinsläufe", "Interest runs"),
  "/funds/$fundId/reports": s("Berichte", "Reports"),
  "/funds/$fundId/reports/templates": s("Berichtsvorlagen", "Report templates"),
  "/funds/$fundId/settings": s("Stammdaten", "Master data"),
  "/funds/$fundId/capital": s("Kapitalkonten", "Capital accounts"),
  "/funds/$fundId/investors": s("Investoren und Zugänge", "Investors and access"),
  "/funds/$fundId/documents": s("Fondsdokumente", "Fund documents"),
  "/funds/$fundId/accounting": s("Buchhaltung", "Accounting"),
  "/funds/$fundId/journal": s("Journal", "Journal"),
  "/funds/$fundId/filings": s("Meldungen", "Reports to funders"),
  "/filings/$id": d("Meldelauf", "Filing run"),
  "/funds/$fundId/capital-source/$metric/$movementId/$positionId": s("Herkunft", "Source"),
  "/vouchers/$id": d("Beleg", "Voucher"),
  "/interest-runs/$id": d("Zinslauf", "Interest run"),
  "/reports": s("Berichte aller Fonds", "Reports of all funds"),
  "/reports/$id": d("Bericht", "Report"),
  "/companies": s("Unternehmen", "Companies"),
  "/companies/$organisationId": d("Unternehmensakte", "Company file"),
  "/dealflow": s("Dealflow", "Dealflow"),
  "/dealflow/analytics": s("Auswertung", "Analytics"),
  "/decision-proposals": s("Beschlussvorlagen", "Decision proposals"),
  "/deals/$id": d("Deal", "Deal"),
  "/contacts": s("Kontakte", "Contacts"),
  "/contacts/suggestions": s("Kontaktvorschläge", "Contact suggestions"),
  "/contacts/import": s("Kontaktimport", "Contact import"),
  "/follow-ups": s("Wiedervorlagen", "Follow-ups"),
  "/organizations/$id": d("Organisation", "Organisation"),
  "/people/$id": d("Person", "Person"),
  "/register": s("Handelsregister", "Commercial register"),
  "/import": s("Datenübernahme", "Data import"),
  "/import/$id": d("Übernahmelauf", "Import run"),
  "/documents": s("Dokumente", "Documents"),
  "/documents/$id": d("Dokument", "Document"),
  "/settings/notifications": s("Benachrichtigungen", "Notifications"),
  "/settings/mailbox": s("Postfach", "Mailbox"),
  "/settings/calendar": s("Kalender", "Calendar"),
  "/settings/display": s("Darstellung", "Appearance"),
  "/settings/security": s("Sicherheit", "Security"),
  "/administration": s("Verwaltung", "Administration"),
  "/help": s("Hilfe", "Help"),
  "/help/setup-list": s("Einrichtungsliste", "Setup checklist"),
};

export type TitelSprache = "de" | "en";

/** Was die Seite gerade zeigt. */
export interface SeitenInhalt {
  /** Überschrift der Seite (bei Datensätzen deren Name). */
  ueberschrift?: string | undefined;
  /** Gewählter Reiter oder Abschnitt, wenn die Adresse einen nennt. */
  reiter?: string | undefined;
}

/** Der Titel einer Seite; `kontext` ist der Name des Fonds, in dem sie steht. */
export function seitenTitel(seite: SeitenName | undefined, sprache: TitelSprache, inhalt: SeitenInhalt = {}, kontext?: string): string {
  const name = seite?.[sprache];
  if (seite?.datensatz) return titelAus([inhalt.reiter ?? name, inhalt.ueberschrift]);
  return titelAus([inhalt.reiter, name, kontext]);
}

const text = (element: Element | null | undefined): string | undefined => {
  if (!element) return undefined;
  const kopie = element.cloneNode(true) as Element;
  kopie.querySelectorAll(".cw-tabs__zaehler").forEach((zaehler) => zaehler.remove());
  return kopie.textContent?.trim() || undefined;
};

/** Liest Überschrift und, mit `suche` aus der Adresse, den gewählten Reiter aus dem Inhalt der Seite. */
export function liesSeite(suche: { tab?: unknown; unter?: unknown } = {}): SeitenInhalt {
  const inhalt = document.querySelector("#inhalt") ?? document.body;
  const reiter = inhalt.querySelector('[role="tab"][aria-selected="true"]');
  const bereich = inhalt.querySelector("[data-bereich-name]")?.getAttribute("data-bereich-name") ?? undefined;
  return {
    ueberschrift: text(inhalt.querySelector("h1")),
    reiter: suche.unter ? (text(reiter) ?? bereich) : suche.tab ? (bereich ?? text(reiter)) : undefined,
  };
}

/**
 * Setzt den Titel und hält ihn aktuell, während die Seite lädt oder Reiter und Sprache wechseln. Änderungen am Inhalt werden je Bild
 * zusammengefasst, damit große Tabellen und Eingaben nicht bei jeder Änderung die Seite lesen. Liefert das Ende der Beobachtung.
 */
export function beobachteTitel(berechne: (sprache: TitelSprache) => string): () => void {
  const setze = () => {
    const titel = berechne(document.documentElement.lang === "en" ? "en" : "de");
    if (document.title !== titel) document.title = titel;
  };
  let abbrechen: (() => void) | null = null;
  const fuehreAus = () => {
    abbrechen = null;
    setze();
  };
  // Im Hintergrund gibt es keine Bilder, gerade dort zählt aber der Titel im Tab: dann entscheidet ein Zeitgeber.
  const plane = () => {
    if (abbrechen) return;
    if (document.hidden) {
      const zeitgeber = setTimeout(fuehreAus, 100);
      abbrechen = () => clearTimeout(zeitgeber);
    } else {
      const bild = requestAnimationFrame(fuehreAus);
      abbrechen = () => cancelAnimationFrame(bild);
    }
  };
  const neuPlanen = () => {
    if (!abbrechen) return;
    abbrechen();
    abbrechen = null;
    plane();
  };
  setze();
  const beobachter = new MutationObserver(plane);
  // Nur der Inhalt und die Sprache: Der Titel selbst (im Kopf des Dokuments) bleibt außen vor, sonst schreiben zwei Beobachter endlos gegeneinander.
  beobachter.observe(document.body, { subtree: true, childList: true, characterData: true, attributeFilter: ["aria-selected", "data-bereich-name"] });
  beobachter.observe(document.documentElement, { attributeFilter: ["lang"] });
  document.addEventListener("visibilitychange", neuPlanen);
  return () => {
    beobachter.disconnect();
    document.removeEventListener("visibilitychange", neuPlanen);
    abbrechen?.();
  };
}
