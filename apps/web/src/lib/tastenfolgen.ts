import { ansichtsSpeicher } from "./abgetrennte-ansicht";
/**
 * Tastenfolgen „g“ und ein Buchstabe (Entscheidung 530): Sprung zu einem Eintrag der Seitenleiste. Sie gelten nur für Einträge, die die Leiste der Person
 * gerade zeigt (Rechte und Zustand des Fonds-Umschalters sind damit berücksichtigt), nicht in Eingabefeldern, nicht mit Strg, Alt oder Cmd und nicht bei
 * offenem Dialog oder Menü. Einzeltasten lassen sich in den Einstellungen (Darstellung) je Gerät abschalten (WCAG 2.1.4).
 */

/** Zweiter Buchstabe → Kennung des Eintrags in der Hauptnavigation. */
export const TASTENFOLGEN: Readonly<Record<string, string>> = {
  t: "heute",
  q: "quartal",
  h: "uebersicht",
  u: "unternehmen",
  b: "bewertungen",
  k: "kennzahlen",
  f: "fonds",
  r: "berichte",
  m: "meldungen",
  d: "dealflow",
  c: "kontakte",
  w: "wiedervorlagen",
};

/** Tastenfolge eines Eintrags als Text („G T“), für die Kennzeichnung in der Seitenleiste. */
export function tasteFuer(eintragId: string): string | undefined {
  const buchstabe = Object.entries(TASTENFOLGEN).find(([, id]) => id === eintragId)?.[0];
  return buchstabe ? `G ${buchstabe.toUpperCase()}` : undefined;
}

/** Wie lange nach „g“ der zweite Buchstabe zählt. */
export const FOLGE_MS = 1500;

const schluessel = (nutzerId: string) => `carraway.tastenfolgen.${nutzerId}`;

/** Ob die Tastenfolgen für diese Person auf diesem Gerät gelten (Standard: an). */
export function tastenfolgenAn(nutzerId: string | undefined): boolean {
  if (!nutzerId) return false;
  try {
    return ansichtsSpeicher().getItem(schluessel(nutzerId)) !== "aus";
  } catch {
    return true;
  }
}

export function setzeTastenfolgen(nutzerId: string, an: boolean): void {
  try {
    if (an) ansichtsSpeicher().removeItem(schluessel(nutzerId));
    else ansichtsSpeicher().setItem(schluessel(nutzerId), "aus");
  } catch {
    // Speicher gesperrt: gilt nur bis zum Neuladen nicht.
  }
}

/** Ob die Taste zu einer Tastenfolge zählen darf: ohne Modifikator, nicht in Eingabefeldern, nicht bei offenem Dialog oder Menü. */
export function zaehltFuerFolge(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "repeat" | "target" | "defaultPrevented">): boolean {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.key.length !== 1) return false;
  const ziel = e.target as HTMLElement | null;
  if (ziel?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox'], [role='combobox'], [role='grid']")) return false;
  if (typeof document !== "undefined" && document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")) return false;
  return true;
}

/**
 * Zustandsmaschine der Folge: liefert die Kennung des Eintrags, wenn „g“ und ein bekannter Buchstabe innerhalb von `FOLGE_MS` kamen, sonst `undefined`.
 * `jetzt` und der Zustand kommen von außen, damit sie ohne Zeitgeber prüfbar ist.
 */
export function folgeSchritt(zustand: { gSeit: number | null }, taste: string, jetzt: number): string | undefined {
  const t = taste.toLowerCase();
  if (zustand.gSeit !== null && jetzt - zustand.gSeit <= FOLGE_MS) {
    zustand.gSeit = null;
    return Object.hasOwn(TASTENFOLGEN, t) ? TASTENFOLGEN[t] : undefined;
  }
  zustand.gSeit = t === "g" ? jetzt : null;
  return undefined;
}
