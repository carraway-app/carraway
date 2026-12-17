import { ansichtsSpeicher } from "./abgetrennte-ansicht";
/**
 * Startseite (Entscheidung 532): wohin die Adresse `/` führt. Vorgabe ist Heute; wählbar sind außerdem die Portfolioübersicht und der zuletzt gewählte
 * Fonds. Die Wahl gilt je Person auf diesem Gerät (wie die Tastenfolgen). Ist sie nicht nutzbar (kein Bereich Portfolio, kein gemerkter Fonds),
 * führt `/` auf Heute.
 */

export const STARTSEITEN = ["heute", "portfolio", "fonds"] as const;
export type Startseite = (typeof STARTSEITEN)[number];

const schluessel = (nutzerId: string) => `carraway.startseite.${nutzerId}`;

export function startseite(nutzerId: string | undefined): Startseite {
  if (!nutzerId) return "heute";
  try {
    const wert = ansichtsSpeicher().getItem(schluessel(nutzerId));
    return (STARTSEITEN as readonly string[]).includes(wert ?? "") ? (wert as Startseite) : "heute";
  } catch {
    return "heute";
  }
}

export function setzeStartseite(nutzerId: string, wahl: Startseite): void {
  try {
    if (wahl === "heute") ansichtsSpeicher().removeItem(schluessel(nutzerId));
    else ansichtsSpeicher().setItem(schluessel(nutzerId), wahl);
  } catch {
    // Speicher gesperrt: es bleibt bei Heute.
  }
}
