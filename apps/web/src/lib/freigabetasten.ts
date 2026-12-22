import { useEffect, useRef } from "react";
import { zaehltFuerFolge } from "./tastenfolgen";

/**
 * Einzeltasten einer geöffneten Ansicht. Es gelten die Regeln der Tastenfolgen (ohne Modifikator, nicht in Eingabefeldern, nicht bei offenem
 * Dialog oder Menü, keine gehaltene Taste).
 */
export function useFreigabeTasten(aktiv: boolean, tasten: Record<string, (() => void) | undefined>) {
  const aktuell = useRef(tasten);
  aktuell.current = tasten;
  useEffect(() => {
    if (!aktiv) return;
    const beiTaste = (e: KeyboardEvent) => {
      if (!zaehltFuerFolge(e)) return;
      const aktion = aktuell.current[e.key.toLowerCase()];
      if (!aktion) return;
      e.preventDefault();
      aktion();
    };
    window.addEventListener("keydown", beiTaste);
    return () => window.removeEventListener("keydown", beiTaste);
  }, [aktiv]);
}
