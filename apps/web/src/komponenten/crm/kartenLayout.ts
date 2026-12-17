import { useEffect, useState } from "react";

/** Schmale Fenster zeigen die Zeilen als Karten (Entscheidungen 573 und 574), dieselbe Grenze wie `karten` an der Tabelle aus `@carraway/ui`. */
const KARTEN = "(max-width: 599px)";
/** `true`, solange das Fenster schmal ist und die Zeilen als Karten erscheinen. */
export function useKarten(): boolean {
  const [karten, setKarten] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(KARTEN).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(KARTEN);
    const aendern = () => setKarten(m.matches);
    aendern();
    m.addEventListener("change", aendern);
    return () => m.removeEventListener("change", aendern);
  }, []);
  return karten;
}
