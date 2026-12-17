import { useEffect, useState } from "react";

export function useFensterbreite(abfrage: string): boolean {
  const [schmal, setSchmal] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(abfrage).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(abfrage);
    const aendern = () => setSchmal(m.matches);
    m.addEventListener("change", aendern);
    return () => m.removeEventListener("change", aendern);
  }, [abfrage]);
  return schmal;
}
