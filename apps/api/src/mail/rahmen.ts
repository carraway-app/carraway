/**
 * Bausteine des gemeinsamen Mailrahmens: Anzeigename, Verweise auf Impressum und Datenschutz, Farben.
 * Der Betreiber der Installation setzt `LEGAL_IMPRINT_URL`, `LEGAL_PRIVACY_URL`, optional `LEGAL_TERMS_URL` und `LEGAL_OPERATOR_LINE`; der Mandant trägt für seinen
 * Kanal eigene Verweise ein. Es gibt keine eigenen Rechtstexte: Fehlt ein Verweis, entfällt die Zeile.
 */

export const STANDARD_ANZEIGENAME = "Carraway";

/** Verweise und Zeile der Fußzeile; alles optional. */
export interface Rechtliches {
  impressum?: string;
  datenschutz?: string;
  /** Optionaler Verweis auf Nutzungsbedingungen; nur für die Seiten der Anmeldung, nicht für die Mailfußzeile. */
  nutzungsbedingungen?: string;
  /** Eine Zeile zum Betreiber (z. B. Name und Ort), reiner Text. */
  zeile?: string;
}

/** Ein Rahmen gilt für genau eine Mail: Anzeigename des Kanals und dessen Rechtsverweise. */
export interface Rahmen {
  name: string;
  rechtliches: Rechtliches;
}

export const STANDARD_RAHMEN: Rahmen = { name: STANDARD_ANZEIGENAME, rechtliches: {} };

export const MAX_URL = 500;
export const MAX_ZEILE = 200;

/** Nur absolute `https`-Adressen ohne Zugangsdaten und Steuerzeichen. */
export function gueltigeHttpsAdresse(wert: string): boolean {
  if (wert.length === 0 || wert.length > MAX_URL || /[\p{Cc}\s"'<>\\^`{|}]/u.test(wert)) return false;
  try {
    const u = new URL(wert);
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function gueltigeRechtszeile(wert: string): boolean {
  return wert.length <= MAX_ZEILE && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(wert);
}

type Umgebungsvariablen = Record<string, string | undefined>;

export class RechtlichesFehler extends Error {}

/** Liest die Betreiberwerte aus der Umgebung; ungültige Werte verhindern den Start mit einer klaren Meldung. */
export function ladeRechtliches(env: Umgebungsvariablen): Rechtliches {
  const adresse = (name: string) => {
    const wert = env[name]?.trim();
    if (!wert) return undefined;
    if (!gueltigeHttpsAdresse(wert)) throw new RechtlichesFehler(`${name} muss eine https-Adresse sein.`);
    return wert;
  };
  const zeile = env.LEGAL_OPERATOR_LINE?.trim();
  if (zeile && !gueltigeRechtszeile(zeile)) throw new RechtlichesFehler("LEGAL_OPERATOR_LINE darf höchstens 200 Zeichen und keine Steuerzeichen enthalten.");
  return { impressum: adresse("LEGAL_IMPRINT_URL"), datenschutz: adresse("LEGAL_PRIVACY_URL"), nutzungsbedingungen: adresse("LEGAL_TERMS_URL"), zeile: zeile || undefined };
}

/** Farben der Mail (hell als sicherer Standard, dunkel über `prefers-color-scheme`); die Schaltfläche erfüllt WCAG AA (Test). */
export const MAIL_FARBEN = {
  hell: { grund: "#f3f6f4", karte: "#ffffff", text: "#18211d", gedaempft: "#505e56", linie: "#d3d9d3", akzent: "#096d69", knopfText: "#ffffff" },
  dunkel: { grund: "#0e1412", karte: "#151d19", text: "#eef3ee", gedaempft: "#a9b6ae", linie: "#2b3832", akzent: "#7ccfc2", knopfText: "#0b1512" },
} as const;
