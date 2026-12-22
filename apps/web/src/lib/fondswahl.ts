import { alle } from "../erweiterung";
import type { Texte } from "../i18n";
import type { FondsRolle } from "./rechte";

/**
 * Einträge der Seitenleiste, die es nur je Fonds gibt (Entscheidung 530). Unter „Alle Fonds“ führen sie auf die Fondswahl `/funds?seite=<eintrag>`; die Wahl
 * eines Fonds öffnet `/funds/$fundId/<pfad>`. `bereich` ist der Bereich, den die Seite zum Lesen braucht (leer: jede Rolle am Fonds).
 */
export interface FondsSeite {
  pfad: string;
  bereich: string;
  /** Mindeststufe, wenn Lesen nicht reicht. */
  stufe?: FondsRolle;
  label: (t: Texte) => string;
}

const KERN: Readonly<Record<string, FondsSeite>> = {
  planung: { pfad: "scenarios", bereich: "portfolio", label: (t) => t.nav.planung },
  zielfonds: { pfad: "target-funds", bereich: "portfolio", label: (t) => t.fondsTabs.zielfonds },
  kapitalkonten: { pfad: "capital", bereich: "finanzen", label: (t) => t.nav.investoren },
  investoren: { pfad: "investors", bereich: "fondsverwaltung", stufe: "verwalter", label: (t) => t.nav.reiter.zugaenge },
  journal: { pfad: "journal", bereich: "finanzen", label: (t) => t.nav.journal },
  belege: { pfad: "vouchers", bereich: "finanzen", label: (t) => t.nav.belege },
  zinsen: { pfad: "interest-runs", bereich: "finanzen", label: (t) => t.nav.zinsen },
  buchhaltung: { pfad: "accounting", bereich: "finanzen", label: (t) => t.nav.buchhaltung },
  stammdaten: { pfad: "settings", bereich: "", label: (t) => t.nav.stammdaten },
  dokumente: { pfad: "documents", bereich: "dokumente", label: (t) => t.nav.dokumente },
};

/** Die Seite je Fonds zu einem Eintrag, auch für Bereiche der Erweiterungen; `undefined` für unbekannte Einträge. */
export function fondsSeite(eintrag: string | undefined): FondsSeite | undefined {
  if (!eintrag) return undefined;
  if (Object.hasOwn(KERN, eintrag)) return KERN[eintrag];
  const reiter = alle("fondsReiter").find((r) => r.id === eintrag);
  return reiter ? { pfad: reiter.pfad, bereich: reiter.bereich ?? "", label: reiter.label } : undefined;
}

/** Eintrag zur Seite je Fonds (`scenarios` → `planung`), für den Wechsel auf „Alle Fonds“. */
export function eintragZuPfad(pfad: string): string | undefined {
  for (const [id, s] of Object.entries(KERN)) if (s.pfad === pfad) return id;
  return alle("fondsReiter").find((r) => r.pfad === pfad)?.id;
}
