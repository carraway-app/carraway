import { useEffect, useRef } from "react";
import { MarkenLogo, useMarke } from "./Marke";

/** Ergänzt die schon angezeigte Abfrageseite, sobald das öffentliche Erscheinungsbild geladen ist. */
export default function ExternLogo({ alt }: { alt: string }) {
  const logo = useRef<HTMLDivElement>(null);
  const marke = useMarke();
  useEffect(() => {
    const rahmen = logo.current?.closest<HTMLElement>(".extern");
    if (!rahmen || !marke || (!marke.light && !marke.dark)) return;
    if (marke.light) rahmen.style.setProperty("--marke-hell", marke.light);
    if (marke.dark) rahmen.style.setProperty("--marke-dunkel", marke.dark);
    rahmen.classList.add("marken-huelle");
    return () => {
      rahmen.classList.remove("marken-huelle");
      rahmen.style.removeProperty("--marke-hell");
      rahmen.style.removeProperty("--marke-dunkel");
    };
  }, [marke]);
  return <div ref={logo}><MarkenLogo logo={marke?.logo} alt={alt} /></div>;
}
