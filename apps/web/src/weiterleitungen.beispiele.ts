import type { Eingabe, Ziel } from "./weiterleitungen";
/**
 * Nur für den Test (`weiterleitungen.test.tsx`): je Weiterleitung die Bedingung in Worten und ein Beispiel mit Eingabe und erwartetem Ziel.
 * Steht getrennt von der Tabelle, damit es nicht im Anfangsumfang der Anwendung landet. Jede Kennung der Tabelle hat genau einen Eintrag.
 */
export interface Beispiel {
  /** Wann die Weiterleitung gilt, in Worten; `immer`, wenn sie ohne Bedingung gilt. */
  wenn: string;
  eingabe: Eingabe;
  ziel: Ziel;
}

const ZEIT_LEER = {};

const fondsListe = (beispielSuche: Record<string, unknown>, nach: string): Beispiel => ({
  wenn: "ein Fonds ist sichtbar (aus fondsId oder zuletzt gewählt)",
  eingabe: { params: {}, search: { fondsId: "f1", ...beispielSuche }, zeit: ZEIT_LEER, fonds: "f1" },
  ziel: { to: nach, params: { fundId: "f1" }, search: beispielSuche },
});

const einstellungsBereich = (reiter: string, nach: string): Beispiel => ({
  wenn: `tab=${reiter}`,
  eingabe: { params: {}, search: { tab: reiter, fehler: "x" }, zeit: ZEIT_LEER },
  ziel: { to: nach, search: { fehler: "x" } },
});

export const BEISPIELE: Readonly<Record<string, Beispiel>> = {
  "beteiligung-akte": {
    wenn: "der Router löst Organisation und Fonds der Beteiligung auf",
    eingabe: { params: { id: "b1" }, search: { tab: "zahlungen", unter: "zinsen", stichtag: "2026-06-30" }, zeit: { stichtag: "2026-06-30" }, firma: { organisationId: "o1", fondsId: "f1" } },
    ziel: { to: "/companies/$organisationId", params: { organisationId: "o1" }, search: { fonds: "f1", tab: "zahlungen", unter: "zinsen", stichtag: "2026-06-30" } },
  },
  "organisation-akte": {
    wenn: "der Kopf der Unternehmensakte liefert die Organisation als Firma",
    eingabe: { params: { id: "o1" }, search: { tab: "register" }, zeit: ZEIT_LEER, firma: { organisationId: "o1" } },
    ziel: { to: "/companies/$organisationId", params: { organisationId: "o1" }, search: { tab: "kapitaltabelle", unter: "register" } },
  },
  "fonds-termine": { wenn: "tab=termine", eingabe: { params: { fundId: "f1" }, search: { tab: "termine" }, zeit: ZEIT_LEER }, ziel: { to: "/today", search: {} } },
  "kontakte-heute": { wenn: "objekt=heute", eingabe: { params: {}, search: { objekt: "heute" }, zeit: ZEIT_LEER }, ziel: { to: "/today", search: {} } },
  "fonds-reiter-kapital": {
    wenn: "tab=kapital",
    eingabe: { params: { fundId: "f1" }, search: { tab: "kapital", stichtag: "2026-06-30" }, zeit: { stichtag: "2026-06-30" } },
    ziel: { to: "/funds/$fundId/capital", params: { fundId: "f1" }, search: { stichtag: "2026-06-30" } },
  },
  "fonds-reiter-dokumente": {
    wenn: "tab=dokumente",
    eingabe: { params: { fundId: "f1" }, search: { tab: "dokumente" }, zeit: ZEIT_LEER },
    ziel: { to: "/funds/$fundId/documents", params: { fundId: "f1" }, search: {} },
  },
  "fonds-reiter-stammdaten": {
    wenn: "tab=abgrenzung|felder",
    eingabe: { params: { fundId: "f1" }, search: { tab: "abgrenzung", stichtag: "2026-06-30" }, zeit: { stichtag: "2026-06-30" } },
    ziel: { to: "/funds/$fundId/settings", params: { fundId: "f1" }, search: { tab: "abgrenzung", stichtag: "2026-06-30" } },
  },
  "szenarien-reiter-bewertung": {
    wenn: "tab=bewertung",
    eingabe: { params: { fundId: "f1" }, search: { tab: "bewertung" }, zeit: ZEIT_LEER },
    ziel: { to: "/funds/$fundId/valuation-scenarios", params: { fundId: "f1" }, search: {} },
  },
  "verwaltung-kapital": {
    wenn: "fondsId und tab=kapital",
    eingabe: { params: {}, search: { fondsId: "f1", tab: "kapital", bewegungId: "b1", stand: "2026-07-01T10:00:00.000Z" }, zeit: { stand: "2026-07-01T10:00:00.000Z" } },
    ziel: { to: "/funds/$fundId/capital", params: { fundId: "f1" }, search: { stand: "2026-07-01T10:00:00.000Z", bewegungId: "b1" } },
  },
  "verwaltung-investoren": {
    wenn: "fondsId und tab=investoren",
    eingabe: { params: {}, search: { fondsId: "f1", tab: "investoren" }, zeit: ZEIT_LEER },
    ziel: { to: "/funds/$fundId/investors", params: { fundId: "f1" }, search: {} },
  },
  "verwaltung-dokumente": {
    wenn: "fondsId und tab=dokumente",
    eingabe: { params: {}, search: { fondsId: "f1", tab: "dokumente", stichtag: "2026-06-30" }, zeit: { stichtag: "2026-06-30" } },
    ziel: { to: "/funds/$fundId/documents", params: { fundId: "f1" }, search: { stichtag: "2026-06-30" } },
  },
  "verwaltung-stammdaten": {
    wenn: "fondsId (ohne tab oder mit einem Abschnitt der Stammdaten)",
    eingabe: { params: {}, search: { fondsId: "f1", tab: "gremien" }, zeit: ZEIT_LEER },
    ziel: { to: "/funds/$fundId/settings", params: { fundId: "f1" }, search: { tab: "gremien" } },
  },
  "verwaltung-mail": { wenn: "immer", eingabe: { params: {}, search: {}, zeit: ZEIT_LEER }, ziel: { to: "/administration", search: { tab: "mail" } } },
  "einstellungen-eigene-seite": {
    wenn: "tab nennt einen Reiter mit eigener Seite einer Erweiterung",
    eingabe: { params: {}, search: { tab: "beispiel", unter: "a" }, zeit: ZEIT_LEER, eigeneSeiten: [{ id: "beispiel", ziel: "/settings/beispiel" }] },
    ziel: { to: "/settings/beispiel", search: { unter: "a" } },
  },
  "belege-im-fonds": fondsListe({}, "/funds/$fundId/vouchers"),
  "zinslaeufe-im-fonds": fondsListe({}, "/funds/$fundId/interest-runs"),
  "buchhaltung-im-fonds": fondsListe({ tab: "export", laufId: "l1", konto: "1200", stichtag: "2026-06-30" }, "/funds/$fundId/accounting"),
  "berichte-im-fonds": fondsListe({ tab: "downloads", stichtag: "2026-06-30", sprache: "en" }, "/funds/$fundId/reports"),
  "berichtsvorlagen-im-fonds": fondsListe({}, "/funds/$fundId/reports/templates"),
  "kontakte-deals": {
    wenn: "objekt=deal",
    eingabe: { params: {}, search: { objekt: "deal", liste: "l1", ansicht: "a1", suche: "alpha", datensatz: "d1" }, zeit: ZEIT_LEER },
    ziel: { to: "/dealflow", search: { darstellung: "liste", liste: "l1", ansicht: "a1", suche: "alpha", deal: "d1" } },
  },
  "einstellungen-benachrichtigungen": einstellungsBereich("benachrichtigungen", "/settings/notifications"),
  "einstellungen-kalender": einstellungsBereich("kalender", "/settings/calendar"),
  "einstellungen-darstellung": einstellungsBereich("darstellung", "/settings/display"),
  "einstellungen-sicherheit": einstellungsBereich("sicherheit", "/settings/security"),
};
