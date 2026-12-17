import { ansichtsSpeicher } from "./abgetrennte-ansicht";
import { useCallback, useState } from "react";
import { useRechte } from "./rechte";

/**
 * Ansichtswahl je angemeldeter Person, lokal im Browser gemerkt (wie der Zustand der Seitenleiste): zum Beispiel Diagramm oder Tabelle in den
 * Kennzahlen. Unbekannte oder gesperrte Werte fallen auf den Standard zurück.
 */
const schluessel = (nutzerId: string, name: string) => `carraway.vorliebe.${nutzerId}.${name}`;

export function ladeVorliebe<T extends string>(nutzerId: string, name: string, erlaubt: readonly T[], standard: T): T {
  if (!nutzerId) return standard;
  try {
    const wert = ansichtsSpeicher().getItem(schluessel(nutzerId, name));
    return erlaubt.includes(wert as T) ? (wert as T) : standard;
  } catch {
    return standard;
  }
}

export function speichereVorliebe(nutzerId: string, name: string, wert: string): void {
  if (!nutzerId) return;
  try {
    ansichtsSpeicher().setItem(schluessel(nutzerId, name), wert);
  } catch {
    // Speicher gesperrt: wird nur nicht gemerkt
  }
}

/** Gemerkte Wahl als Zustand: liest beim ersten Zeichnen (und sobald die Person bekannt ist) und schreibt bei jeder Änderung. */
export function useVorliebe<T extends string>(name: string, erlaubt: readonly T[], standard: T): [T, (wert: T) => void] {
  const nutzerId = useRechte().ich?.id ?? "";
  const [stand, setStand] = useState<{ nutzerId: string; wert: T }>(() => ({ nutzerId, wert: ladeVorliebe(nutzerId, name, erlaubt, standard) }));
  if (stand.nutzerId !== nutzerId) setStand({ nutzerId, wert: ladeVorliebe(nutzerId, name, erlaubt, standard) });
  const setze = useCallback(
    (wert: T) => {
      setStand({ nutzerId, wert });
      speichereVorliebe(nutzerId, name, wert);
    },
    [nutzerId, name],
  );
  return [stand.nutzerId === nutzerId ? stand.wert : ladeVorliebe(nutzerId, name, erlaubt, standard), setze];
}
