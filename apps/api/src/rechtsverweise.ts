import type { Db } from "@carraway/db";
import type { Rechtliches } from "./mail/rahmen";

/**
 * Verweise auf Impressum, Datenschutzerklärung und optional Nutzungsbedingungen für die Seiten der Anmeldung und die Fußleiste der Anwendung.
 * Quelle sind dieselben Einstellungen wie für die Mailfußzeile (`LEGAL_IMPRINT_URL`, `LEGAL_PRIVACY_URL`, `LEGAL_TERMS_URL`); eine Erweiterung kann sie
 * je Installation überschreiben (`ApiErweiterung.rechtsverweise`). Ohne Werte erscheint nichts.
 */
export interface Rechtsverweise {
  impressum?: string;
  datenschutz?: string;
  nutzungsbedingungen?: string;
}

export type RechtsverweiseLeser = () => Promise<Rechtsverweise>;

export type RechtsverweiseUeberschreibung = (k: { db: Db }, basis: Rechtsverweise) => Promise<Rechtsverweise>;

/** Nur die drei Verweise aus den Betreiberwerten (nie die Betreiberzeile). */
export function ausRechtlichem(r: Rechtliches | undefined): Rechtsverweise {
  return {
    ...(r?.impressum ? { impressum: r.impressum } : {}),
    ...(r?.datenschutz ? { datenschutz: r.datenschutz } : {}),
    ...(r?.nutzungsbedingungen ? { nutzungsbedingungen: r.nutzungsbedingungen } : {}),
  };
}

/** Liest die Verweise: Betreiberwerte, dann die Überschreibungen der Erweiterungen. Ein Fehler dabei lässt die bisherigen Werte stehen. */
export function erstelleRechtsverweise(db: Db, basis: Rechtliches | undefined, ueberschreibungen: readonly RechtsverweiseUeberschreibung[]): RechtsverweiseLeser {
  const grund = ausRechtlichem(basis);
  return async () => {
    let stand = grund;
    for (const u of ueberschreibungen) {
      try {
        stand = ausRechtlichem(await u({ db }, stand));
      } catch {
        // bisherige Werte bleiben bestehen
      }
    }
    return stand;
  };
}

const maskiere = (wert: string) => wert.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Setzt die Verweise in das ausgelieferte HTML der Oberfläche, damit sie ohne Skript erkennbar sind. Sie stehen im Wurzelelement der Oberfläche
 * und werden beim Start der Anwendung durch deren eigene Fußleiste ersetzt. Ohne Verweise bleibt das HTML unverändert.
 */
export function setzeRechtsverweiseEin(html: string, r: Rechtsverweise): string {
  const eintraege: [string | undefined, string][] = [[r.impressum, "Impressum"], [r.datenschutz, "Datenschutz"], [r.nutzungsbedingungen, "Nutzungsbedingungen"]];
  const links = eintraege.filter((e): e is [string, string] => Boolean(e[0])).map(([url, name]) => `<a href="${maskiere(url)}" rel="noopener noreferrer">${name}</a>`);
  if (links.length === 0) return html;
  const block = `<nav id="rechtsverweise" aria-label="Rechtliches" style="font:14px system-ui,sans-serif;padding:16px;display:flex;gap:16px;flex-wrap:wrap">${links.join("")}</nav>`;
  return html.replace(/<div id="root">\s*<\/div>/, () => `<div id="root">${block}</div>`);
}
