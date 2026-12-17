import { ansichtsSpeicher } from "./lib/abgetrennte-ansicht";
/** Zuletzt gewählter Fonds: Das Portfolio in der Navigation führt dorthin zurück, auch von anderen Seiten aus. */
const SCHLUESSEL = "carraway.fonds";

export function letzterFonds(): string | null {
  try {
    return ansichtsSpeicher().getItem(SCHLUESSEL);
  } catch {
    return null;
  }
}

export function merkeFonds(fondsId: string): void {
  try {
    ansichtsSpeicher().setItem(SCHLUESSEL, fondsId);
  } catch {
    // Speicher gesperrt: wird nur nicht gemerkt
  }
}

/** Zustand der Seitenleiste je angemeldeter Person: schmal (nur Zeichen). Früher gemerkte eingeklappte Gruppen werden nicht mehr gelesen. */
export interface NavZustand {
  schmal: boolean;
}

const NAV_STANDARD: NavZustand = { schmal: false };
const navSchluessel = (nutzerId: string) => `carraway.nav.${nutzerId}`;

export function ladeNavZustand(nutzerId: string): NavZustand {
  try {
    const roh = ansichtsSpeicher().getItem(navSchluessel(nutzerId));
    if (!roh) return NAV_STANDARD;
    const w = JSON.parse(roh) as Partial<NavZustand>;
    return { schmal: w.schmal === true };
  } catch {
    return NAV_STANDARD;
  }
}

export function speichereNavZustand(nutzerId: string, zustand: NavZustand): void {
  try {
    ansichtsSpeicher().setItem(navSchluessel(nutzerId), JSON.stringify(zustand));
  } catch {
    // Speicher gesperrt: wird nur nicht gemerkt
  }
}
