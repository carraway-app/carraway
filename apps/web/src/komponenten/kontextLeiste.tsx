import { createContext, useContext, useLayoutEffect } from "react";
import type { NavigateOptions } from "@tanstack/react-router";
import type { Brotkrume, Kontext } from "./navigation";

/**
 * Objektkontext der Seitenleiste: Detailseiten (Beteiligung, Deal, Organisation, Person) melden ihre Orte, ihren Rückweg und ihren Kopf an,
 * der Rahmen zeigt sie statt der globalen oder der Fondsleiste. Die Einträge sind Adressen derselben Seite (`?tab=…`).
 */
export type ObjektKontext = Omit<Kontext, "art"> & {
  /** Kennung des aktiven Eintrags (die Seite kennt ihn aus der Adresse); ohne Angabe entscheidet `aktiv` der Einträge. */
  aktivId?: string | undefined;
};

type Setzen = (kontext: ObjektKontext | null) => void;

export const KontextLeisteKontext = createContext<Setzen>(() => {});

/** Signatur ohne Zeichen (React-Elemente) und Funktionen: Nur wenn sich Orte, Ziele oder Texte ändern, wird neu gesetzt. */
function signatur(k: ObjektKontext | null): string {
  if (!k) return "";
  return JSON.stringify(k, (schluessel, wert: unknown) => (schluessel === "icon" || typeof wert === "function" ? undefined : wert)) + k.gruppen.map((g) => g.items.map((i) => i.id).join(",")).join("|");
}

/** Meldet den Objektkontext an, solange die Seite steht. `aktiv` der Einträge berechnet die Seite (Reiter aus der Adresse). */
export function useObjektKontext(kontext: ObjektKontext | null): void {
  const setze = useContext(KontextLeisteKontext);
  const sig = signatur(kontext);
  // Absichtlich nur bei geänderter Signatur: Zeichen und Funktionen sind je Render neue Objekte, bedeuten aber dasselbe.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => setze(kontext), [sig, setze]);
  useLayoutEffect(() => () => setze(null), [setze]);
}

/** Krümel einer Seite und, wenn sie einen hat, ihr Rückweg für „Zurück“ in der Leiste (ohne Herkunft in der Adresse). */
export interface SeitenKruemel {
  krumen: Brotkrume[];
  zurueck?: { label: string; ziel: NavigateOptions } | undefined;
}

type KruemelSetzen = (kruemel: SeitenKruemel | null) => void;

export const KruemelKontext = createContext<KruemelSetzen>(() => {});

/**
 * Meldet die Krümel einer Seite an, deren Heimat nicht in einer Seitenleiste liegt (Einstellungen im Konto, Dokument mit seinem Ziel). Der Rahmen
 * zeigt sie statt der aus der Leiste abgeleiteten; die Seite folgt dabei ihrer Heimat im Verzeichnis (`sitemap.ts`), nicht dem Weg.
 */
export function useKruemel(krumen: Brotkrume[] | null, zurueck?: SeitenKruemel["zurueck"]): void {
  const setze = useContext(KruemelKontext);
  const sig = krumen ? JSON.stringify([krumen, zurueck ?? null]) : "";
  // Absichtlich nur bei geänderter Signatur: Die Ziele sind je Render neue Objekte, bedeuten aber dasselbe.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => setze(krumen ? { krumen, zurueck } : null), [sig, setze]);
  useLayoutEffect(() => () => setze(null), [setze]);
}
