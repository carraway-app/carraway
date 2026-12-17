/**
 * Sitemap der Weboberfläche: jede Route des Routers mit Adresse, Name, Bereich, Heimat in der Navigation, Rechte-Hinweis und Quelldatei.
 * Nur Struktur, keine Bewertungen. Der Abgleichstest (`sitemap.test.ts`) vergleicht das Verzeichnis in beide Richtungen mit dem Router
 * und mit der Seitenleiste; der Link-Rundgang (`scripts/abnahme/link-rundgang.mjs`) liest es zur Laufzeit.
 *
 * Die Datei hat keine Importe, damit Skripte sie ohne Bau laden können. Die Anwendung selbst importiert sie nicht (Anfangsumfang).
 * Routen der Erweiterungen stehen in `ee/web/src/sitemap.ts` (nur in der Oberfläche „Voll“).
 */

/**
 * Art der Route:
 * - `seite`: eigene Seite.
 * - `rahmen`: Layout ohne eigenen Inhalt, ihre Kinder sind die Seiten.
 * - `weiche`: leitet je nach Rechten und Zustand weiter, zeigt höchstens einen Platzhalter.
 * - `weiterleitung`: leitet immer auf eine andere Adresse.
 * - `fallback`: Seite für unbekannte Adressen.
 * - `wurzel`: Wurzel des Routers (Wächter der Anmeldung).
 */
export type SeitenArt = "seite" | "rahmen" | "weiche" | "weiterleitung" | "fallback" | "wurzel";

/**
 * Rahmen der Seite:
 * - `ohne-rahmen`: Anmelde- und Pflichtseiten ohne Seitenleiste.
 * - `global`: Seitenleiste im globalen Kontext.
 * - `fonds`: Seitenleiste im Fondskontext.
 * - `objekt`: Detailseite mit Seitenleiste im Objektkontext (Beteiligung, Organisation, Person, Deal, Dokument).
 * - `konto`: Seiten aus dem Kontomenü (Einstellungen, Verwaltung, Hilfe).
 */
export type SeitenKontext = "ohne-rahmen" | "global" | "fonds" | "objekt" | "konto";

/**
 * Fachgebiet der Seitenleiste (Entscheidung 530): Portfolio, Fonds und Investoren, Beziehungen, Daten; dazu das Kontomenü für Einstellungen,
 * Verwaltung und Hilfe. Es deckt sich fast eins zu eins mit den Bereichen des Rechtemodells. Darüber steht „Arbeit“ ohne Kopf (Heute, Quartal;
 * Entscheidung 531): Einstiege über alle Bereiche, die je Quelle auf die Fachseiten führen.
 */
export type Fachgebiet = "arbeit" | "portfolio" | "fonds" | "beziehungen" | "daten" | "konto";

/**
 * Heimat einer Seite: genau ein Ort in der Navigation, unabhängig vom Weg, auf dem die Person kam. Sie bestimmt die Markierung in der Seitenleiste
 * und die Krümel („Fachgebiet / Gruppe / Eintrag / Seite“). Weitere Wege auf dieselbe Seite sind Verknüpfungen, keine zweite Heimat.
 */
export interface Heimat {
  fachgebiet: Fachgebiet;
  /** Gruppe innerhalb des Fachgebiets (zum Beispiel Finanzen); ohne Angabe liegt der Eintrag direkt im Fachgebiet. */
  gruppe?: string;
  /** `id` des Eintrags der Seitenleiste (`navigation.tsx`, Reiter einer Erweiterung) bzw. des Kontomenüs. */
  eintrag: string;
}

export interface SitemapSeite {
  /** Kennung der Route im Router (`routesById`). */
  id: string;
  /** Adressmuster mit `$param` für Pfadparameter, ohne abschließenden Schrägstrich (außer der Wurzel). */
  pfad: string;
  /** Neutraler Name der Seite. */
  name: string;
  art: SeitenArt;
  kontext: SeitenKontext;
  /** Bereich des Rechtemodells, zu dem die Seite gehört; ohne Angabe gehört sie zu keinem Bereich. */
  bereich?: string;
  /** Kurzer Hinweis auf weitere Voraussetzungen (Rolle, Verwalter, Abschnitte). */
  rechte?: string;
  /**
   * Heimat in der Navigation. `null` nur für Seiten ohne Seitenleiste (Anmeldung, eigene Einstiege), für Weichen und Weiterleitungen, die nur
   * weiterführen, und für Seiten, deren Heimat aus den Daten folgt (`heimatAusDaten`).
   */
  heimat: Heimat | null;
  /** Die Heimat folgt dem Datensatz (zum Beispiel das Dokument seinem Ziel); kurz, woraus. */
  heimatAusDaten?: string;
  /** Quelldatei der Seite (ab Wurzel des Repositorys). */
  quelle: string;
  /** Einstieg, zu dem die Route gehört; ohne Angabe die Anwendung. */
  einstieg?: "anwendung" | "portal" | "betreiber" | "unternehmen";
}

const S = "apps/web/src/seiten/";
const R = "apps/web/src/router.tsx";

const arbeit = (eintrag: string): Heimat => ({ fachgebiet: "arbeit", eintrag });
const portfolio = (eintrag: string): Heimat => ({ fachgebiet: "portfolio", eintrag });
const fonds = (eintrag: string, gruppe?: string): Heimat => ({ fachgebiet: "fonds", eintrag, ...(gruppe ? { gruppe } : {}) });
const finanzen = (eintrag: string): Heimat => fonds(eintrag, "finanzen");
const beziehungen = (eintrag: string): Heimat => ({ fachgebiet: "beziehungen", eintrag });
const daten = (eintrag: string): Heimat => ({ fachgebiet: "daten", eintrag });
const konto = (eintrag: string): Heimat => ({ fachgebiet: "konto", eintrag });

export const SEITEN: readonly SitemapSeite[] = [
  // Wurzel, Weichen und Fallback
  { id: "__root__", pfad: "/", name: "Wurzel (Wächter der Anmeldung)", art: "wurzel", kontext: "ohne-rahmen", heimat: null, quelle: R },
  { id: "/$", pfad: "/$", name: "Seite nicht gefunden", art: "fallback", kontext: "ohne-rahmen", heimat: null, quelle: `${S}NichtGefunden.tsx` },
  { id: "/", pfad: "/", name: "Start", art: "weiterleitung", kontext: "global", rechte: "Startseite je Person und Gerät: Heute (Vorgabe), Portfolioübersicht oder zuletzt gewählter Fonds", heimat: null, quelle: R },

  // Anmeldung und Pflichtseiten
  { id: "/sign-in", pfad: "/sign-in", name: "Anmelden", art: "seite", kontext: "ohne-rahmen", heimat: null, quelle: `${S}Anmelden.tsx` },
  { id: "/setup", pfad: "/setup", name: "Einrichtung der Installation", art: "seite", kontext: "ohne-rahmen", heimat: null, quelle: `${S}Einrichtung.tsx` },
  { id: "/forgot-password", pfad: "/forgot-password", name: "Passwort vergessen", art: "seite", kontext: "ohne-rahmen", heimat: null, quelle: `${S}PasswortVergessen.tsx` },
  { id: "/set-password", pfad: "/set-password", name: "Passwort festlegen", art: "seite", kontext: "ohne-rahmen", rechte: "Link aus der Mail, ohne Sitzung", heimat: null, quelle: `${S}PasswortSetzen.tsx` },
  { id: "/change-password", pfad: "/change-password", name: "Passwort ändern", art: "seite", kontext: "ohne-rahmen", rechte: "Pflichtseite bei Startpasswort", heimat: null, quelle: `${S}PasswortAendern.tsx` },
  { id: "/two-factor-setup", pfad: "/two-factor-setup", name: "Zweiten Faktor einrichten", art: "seite", kontext: "ohne-rahmen", rechte: "Pflichtseite, wenn die Installation den zweiten Faktor verlangt", heimat: null, quelle: `${S}ZweiFaktor.tsx` },
  { id: "/portal-notice", pfad: "/portal-notice", name: "Hinweis zum Portalzugang", art: "seite", kontext: "ohne-rahmen", rechte: "Zugänge von Investoren ohne Portal", heimat: null, quelle: `${S}PortalHinweis.tsx` },

  // Arbeit (Entscheidung 531)
  { id: "/today", pfad: "/today", name: "Heute", art: "seite", kontext: "global", rechte: "jede Rolle; jede Quelle nach Bereich und Fonds, Freigaben ab Stufe Freigeber", heimat: arbeit("heute"), quelle: `${S}Heute.tsx` },
  { id: "/quarter", pfad: "/quarter", name: "Quartal", art: "seite", kontext: "global", rechte: "einer der Bereiche Kennzahlen, Portfolio, Berichte, Meldewesen; Stufen je Fonds nach Bereich", heimat: arbeit("quartal"), quelle: `${S}Quartal.tsx` },

  // Globale Übersicht
  { id: "/funds", pfad: "/funds", name: "Fonds", art: "seite", kontext: "global", rechte: "Liste für alle; frühere Adressen mit `fondsId` führen in den Fonds", heimat: fonds("fonds"), quelle: `${S}Fondsverwaltung.tsx` },
  { id: "/portfolio", pfad: "/portfolio", name: "Portfolioübersicht", art: "seite", kontext: "global", bereich: "portfolio", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: portfolio("uebersicht"), quelle: `${S}PortfolioDashboard.tsx` },
  // Listen über alle Fonds (Entscheidung 530); die Liste der Berichte steht bei den Berichten.
  { id: "/valuations", pfad: "/valuations", name: "Bewertungen aller Fonds", art: "seite", kontext: "global", bereich: "portfolio", rechte: "nur Fonds mit Portfolio; Freigaben auf der Seite des Fonds", heimat: portfolio("bewertungen"), quelle: `${S}Uebergreifend.tsx` },
  { id: "/metric-requests", pfad: "/metric-requests", name: "Kennzahlenabfragen aller Fonds", art: "seite", kontext: "global", bereich: "kennzahlen", rechte: "nur Fonds mit Kennzahlen", heimat: portfolio("kennzahlen"), quelle: `${S}Uebergreifend.tsx` },
  { id: "/filings", pfad: "/filings", name: "Meldungen aller Fonds", art: "seite", kontext: "global", bereich: "meldewesen", rechte: "nur Fonds mit Meldewesen", heimat: fonds("meldungen"), quelle: `${S}Uebergreifend.tsx` },

  // Fondskontext, Seiten unter dem Fondsrahmen
  { id: "/funds/$fundId", pfad: "/funds/$fundId", name: "Fondsrahmen", art: "rahmen", kontext: "fonds", heimat: null, quelle: `${S}Fondsrahmen.tsx` },
  { id: "/funds/$fundId/", pfad: "/funds/$fundId", name: "Fondsübersicht", art: "seite", kontext: "fonds", bereich: "portfolio", heimat: portfolio("uebersicht"), quelle: `${S}Portfolio.tsx` },
  { id: "/funds/$fundId/metrics", pfad: "/funds/$fundId/metrics", name: "Kennzahlenabfragen", art: "seite", kontext: "fonds", bereich: "kennzahlen", heimat: portfolio("kennzahlen"), quelle: `${S}Kennzahlenabfragen.tsx` },
  { id: "/funds/$fundId/scenarios", pfad: "/funds/$fundId/scenarios", name: "Szenarien", art: "seite", kontext: "fonds", bereich: "portfolio", heimat: portfolio("planung"), quelle: `${S}Szenarien.tsx` },
  { id: "/funds/$fundId/valuation-scenarios", pfad: "/funds/$fundId/valuation-scenarios", name: "Bewertungsszenarien", art: "seite", kontext: "fonds", bereich: "portfolio", heimat: portfolio("planung"), quelle: `${S}Bewertungsszenarien.tsx` },
  { id: "/funds/$fundId/reserves", pfad: "/funds/$fundId/reserves", name: "Reserven", art: "seite", kontext: "fonds", bereich: "portfolio", heimat: portfolio("planung"), quelle: `${S}Reserven.tsx` },
  { id: "/funds/$fundId/interest", pfad: "/funds/$fundId/interest", name: "Zinsstand", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("zinsen"), quelle: `${S}Zinsen.tsx` },
  { id: "/funds/$fundId/valuation-round", pfad: "/funds/$fundId/valuation-round", name: "Bewertungen zum Stichtag", art: "seite", kontext: "fonds", bereich: "portfolio", rechte: "Freigabe ab Stufe Freigeber", heimat: portfolio("bewertungen"), quelle: `${S}Bewertungsarbeitsraum.tsx` },
  { id: "/funds/$fundId/target-funds", pfad: "/funds/$fundId/target-funds", name: "Zielfonds", art: "seite", kontext: "fonds", bereich: "portfolio", heimat: portfolio("zielfonds"), quelle: `${S}Zielfonds.tsx` },
  { id: "/funds/$fundId/vouchers", pfad: "/funds/$fundId/vouchers", name: "Belege", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("belege"), quelle: `${S}Belege.tsx` },
  { id: "/funds/$fundId/interest-runs", pfad: "/funds/$fundId/interest-runs", name: "Zinsläufe", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("zinsen"), quelle: `${S}Zinslaeufe.tsx` },
  { id: "/funds/$fundId/reports", pfad: "/funds/$fundId/reports", name: "Berichte", art: "seite", kontext: "fonds", bereich: "berichte", heimat: fonds("berichte"), quelle: `${S}Berichte.tsx` },
  { id: "/funds/$fundId/reports/templates", pfad: "/funds/$fundId/reports/templates", name: "Berichtsvorlagen", art: "seite", kontext: "fonds", bereich: "berichte", heimat: fonds("berichte"), quelle: `${S}Vorlagen.tsx` },
  { id: "/funds/$fundId/settings", pfad: "/funds/$fundId/settings", name: "Fondsstammdaten", art: "seite", kontext: "fonds", rechte: "jede Rolle am Fonds; Abschnitte einzeln nach Bereich", heimat: fonds("stammdaten"), quelle: `${S}Fondsverwaltung.tsx` },
  { id: "/funds/$fundId/capital", pfad: "/funds/$fundId/capital", name: "Kapitalkonten", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: fonds("kapitalkonten"), quelle: `${S}Fondsverwaltung.tsx` },
  { id: "/funds/$fundId/investors", pfad: "/funds/$fundId/investors", name: "Investoren und Zugänge", art: "seite", kontext: "fonds", bereich: "fondsverwaltung", rechte: "Stufe Verwalter; sonst führt die Seite zu den Kapitalkonten", heimat: fonds("investoren"), quelle: `${S}Fondsverwaltung.tsx` },
  { id: "/funds/$fundId/documents", pfad: "/funds/$fundId/documents", name: "Fondsdokumente", art: "seite", kontext: "fonds", bereich: "dokumente", heimat: fonds("dokumente"), quelle: `${S}Fondsverwaltung.tsx` },
  { id: "/funds/$fundId/accounting", pfad: "/funds/$fundId/accounting", name: "Buchhaltung", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("buchhaltung"), quelle: `${S}Buchhaltung.tsx` },

  // Fondskontext, Seiten außerhalb des Fondsrahmens
  { id: "/funds/$fundId/journal", pfad: "/funds/$fundId/journal", name: "Journal", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("journal"), quelle: `${S}Journal.tsx` },
  { id: "/funds/$fundId/filings", pfad: "/funds/$fundId/filings", name: "Meldungen", art: "seite", kontext: "fonds", bereich: "meldewesen", heimat: fonds("meldungen"), quelle: `${S}Meldungen.tsx` },
  { id: "/filings/$id", pfad: "/filings/$id", name: "Meldelauf", art: "seite", kontext: "fonds", bereich: "meldewesen", heimat: fonds("meldungen"), quelle: `${S}Meldelauf.tsx` },
  { id: "/funds/$fundId/capital-source/$metric/$movementId/$positionId", pfad: "/funds/$fundId/capital-source/$metric/$movementId/$positionId", name: "Herkunft einer Kapitalkennzahl", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: fonds("kapitalkonten"), quelle: `${S}KapitalQuelle.tsx` },
  { id: "/vouchers", pfad: "/vouchers", name: "Belege (frühere Adresse)", art: "weiche", kontext: "fonds", bereich: "finanzen", rechte: "führt in den Fonds aus `fondsId` oder den zuletzt gewählten", heimat: null, quelle: R },
  { id: "/vouchers/$id", pfad: "/vouchers/$id", name: "Beleg", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("belege"), quelle: `${S}Beleg.tsx` },
  { id: "/interest-runs", pfad: "/interest-runs", name: "Zinsläufe (frühere Adresse)", art: "weiche", kontext: "fonds", bereich: "finanzen", rechte: "führt in den Fonds aus `fondsId` oder den zuletzt gewählten", heimat: null, quelle: R },
  { id: "/interest-runs/$id", pfad: "/interest-runs/$id", name: "Zinslauf", art: "seite", kontext: "fonds", bereich: "finanzen", heimat: finanzen("zinsen"), quelle: `${S}Zinslauf.tsx` },
  { id: "/accounting", pfad: "/accounting", name: "Buchhaltung (frühere Adresse)", art: "weiche", kontext: "fonds", bereich: "finanzen", rechte: "führt in den Fonds aus `fondsId` oder den zuletzt gewählten", heimat: null, quelle: R },
  { id: "/reports", pfad: "/reports", name: "Berichte aller Fonds", art: "seite", kontext: "global", bereich: "berichte", rechte: "nur Fonds mit Berichten; mit `fondsId` oder `tab` führt die frühere Adresse in den Fonds", heimat: fonds("berichte"), quelle: `${S}Uebergreifend.tsx` },
  { id: "/reports/templates", pfad: "/reports/templates", name: "Berichtsvorlagen (frühere Adresse)", art: "weiche", kontext: "fonds", bereich: "berichte", rechte: "führt in den Fonds aus `fondsId` oder den zuletzt gewählten", heimat: null, quelle: R },
  { id: "/reports/$id", pfad: "/reports/$id", name: "Bericht", art: "seite", kontext: "fonds", bereich: "berichte", rechte: "Freigabe ab Stufe Freigeber", heimat: fonds("berichte"), quelle: `${S}Bericht.tsx` },

  // Beteiligung (Objektkontext)
  { id: "/companies", pfad: "/companies", name: "Unternehmen", art: "seite", kontext: "global", bereich: "portfolio", rechte: "Nur Positionen an Fonds mit Portfolio", heimat: portfolio("unternehmen"), quelle: `${S}Unternehmen.tsx` },
  { id: "/companies/$organisationId", pfad: "/companies/$organisationId", name: "Unternehmensakte", art: "seite", kontext: "objekt", bereich: "portfolio", rechte: "Kontakte oder Portfolio an einem haltenden Fonds; Abschnitte einzeln nach Bereich", heimat: portfolio("unternehmen"), quelle: `${S}Unternehmensakte.tsx` },
  { id: "/investments/$id", pfad: "/investments/$id", name: "Beteiligung (alte Adresse, in die Unternehmensakte)", art: "weiterleitung", kontext: "objekt", bereich: "portfolio", rechte: "Portfolio am Fonds der Beteiligung", heimat: null, quelle: R },

  // Dealflow
  { id: "/dealflow", pfad: "/dealflow", name: "Dealflow", art: "seite", kontext: "global", bereich: "dealflow", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: beziehungen("dealflow"), quelle: `${S}Dealflow.tsx` },
  { id: "/dealflow/analytics", pfad: "/dealflow/analytics", name: "Dealflow-Auswertung", art: "seite", kontext: "global", bereich: "dealflow", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: beziehungen("dealflow"), quelle: `${S}Auswertung.tsx` },
  { id: "/decision-proposals", pfad: "/decision-proposals", name: "Beschlussvorlagen", art: "seite", kontext: "global", bereich: "dealflow", rechte: "Fonds als Filter in `fondsId`; ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: beziehungen("dealflow"), quelle: `${S}Beschlussvorlagen.tsx` },
  { id: "/deals/$id", pfad: "/deals/$id", name: "Deal", art: "seite", kontext: "objekt", bereich: "dealflow", rechte: "Abschnitte einzeln nach Bereich", heimat: beziehungen("dealflow"), quelle: `${S}Deal.tsx` },

  // Kontakte
  { id: "/contacts", pfad: "/contacts", name: "Kontakte", art: "seite", kontext: "global", bereich: "kontakte", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: beziehungen("kontakte"), quelle: `${S}Kontakte.tsx` },
  { id: "/contacts/suggestions", pfad: "/contacts/suggestions", name: "Kontaktvorschläge", art: "seite", kontext: "global", bereich: "kontakte", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: beziehungen("kontakte"), quelle: `${S}KontaktVorschlaege.tsx` },
  { id: "/contacts/import", pfad: "/contacts/import", name: "Kontaktimport", art: "seite", kontext: "global", bereich: "kontakte", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: beziehungen("kontakte"), quelle: `${S}KontaktImport.tsx` },
  { id: "/follow-ups", pfad: "/follow-ups", name: "Wiedervorlagen", art: "seite", kontext: "global", bereich: "kontakte", heimat: beziehungen("wiedervorlagen"), quelle: `${S}WiedervorlagenListe.tsx` },
  { id: "/organizations/$id", pfad: "/organizations/$id", name: "Organisation", art: "seite", kontext: "objekt", bereich: "kontakte", rechte: "Abschnitte einzeln nach Bereich; eine Firma öffnet die Unternehmensakte", heimat: beziehungen("kontakte"), quelle: `${S}Organisation.tsx` },
  { id: "/people/$id", pfad: "/people/$id", name: "Person", art: "seite", kontext: "objekt", bereich: "kontakte", heimat: beziehungen("kontakte"), quelle: `${S}Person.tsx` },

  // Daten
  { id: "/register", pfad: "/register", name: "Handelsregister", art: "seite", kontext: "global", bereich: "kontakte", rechte: "ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: daten("register"), quelle: `${S}RegisterUebersicht.tsx` },
  { id: "/import", pfad: "/import", name: "Datenübernahme", art: "seite", kontext: "global", bereich: "daten", rechte: "mindestens Stufe Bearbeiter; ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: daten("import"), quelle: `${S}Import.tsx` },
  { id: "/import/$id", pfad: "/import/$id", name: "Übernahmelauf", art: "seite", kontext: "global", bereich: "daten", rechte: "mindestens Stufe Bearbeiter; ohne den Bereich die Ansicht „Kein Zugriff für Ihre Rolle“", heimat: daten("import"), quelle: `${S}ImportLauf.tsx` },

  // Dokumente
  { id: "/documents", pfad: "/documents", name: "Dokumente", art: "seite", kontext: "global", bereich: "dokumente", rechte: "Bereich Dokumente; je Dokument nach den Rechten an den Zielen", heimat: fonds("dokumente"), quelle: `${S}DokumenteUebergreifend.tsx` },
  { id: "/documents/$id", pfad: "/documents/$id", name: "Dokument", art: "seite", kontext: "objekt", bereich: "dokumente", heimat: null, heimatAusDaten: "Ablage des Ziels (Fonds, Firma, Deal, Person)", quelle: `${S}Dokument.tsx` },

  // Konto: Einstellungen, Verwaltung, Hilfe
  { id: "/settings/notifications", pfad: "/settings/notifications", name: "Einstellungen: Benachrichtigungen", art: "seite", kontext: "konto", rechte: "für alle angemeldeten Personen", heimat: konto("einstellungen"), quelle: `${S}EinstellungenPostfach.tsx` },
  { id: "/settings/mailbox", pfad: "/settings/mailbox", name: "Einstellungen: Postfach", art: "seite", kontext: "konto", bereich: "kontakte", rechte: "ohne Bereich Kontakte führt die Adresse auf die Benachrichtigungen; Rücksprung der Anbieter nach der Anmeldung; frühere Reiter (`tab`) führen auf ihren Bereich", heimat: konto("einstellungen"), quelle: `${S}EinstellungenPostfach.tsx` },
  { id: "/settings/calendar", pfad: "/settings/calendar", name: "Einstellungen: Kalender", art: "seite", kontext: "konto", rechte: "für alle angemeldeten Personen", heimat: konto("einstellungen"), quelle: `${S}EinstellungenPostfach.tsx` },
  { id: "/settings/display", pfad: "/settings/display", name: "Einstellungen: Darstellung", art: "seite", kontext: "konto", rechte: "für alle angemeldeten Personen", heimat: konto("einstellungen"), quelle: `${S}EinstellungenPostfach.tsx` },
  { id: "/settings/security", pfad: "/settings/security", name: "Einstellungen: Sicherheit", art: "seite", kontext: "konto", rechte: "für alle angemeldeten Personen", heimat: konto("einstellungen"), quelle: `${S}EinstellungenPostfach.tsx` },
  { id: "/administration", pfad: "/administration", name: "Verwaltung", art: "seite", kontext: "konto", rechte: "nur globale Verwalter", heimat: konto("verwaltung"), quelle: `${S}Verwaltung.tsx` },
  { id: "/administration/mail", pfad: "/administration/mail", name: "Mailversand (alte Adresse)", art: "weiterleitung", kontext: "konto", rechte: "nur globale Verwalter", heimat: null, quelle: R },
  { id: "/help", pfad: "/help", name: "Hilfe", art: "seite", kontext: "konto", heimat: konto("hilfe"), quelle: `${S}Hilfe.tsx` },
  { id: "/help/setup-list", pfad: "/help/setup-list", name: "Hilfe zur Einrichtungsliste", art: "seite", kontext: "konto", heimat: konto("hilfe"), quelle: `${S}HilfeEinrichtungsliste.tsx` },
];
