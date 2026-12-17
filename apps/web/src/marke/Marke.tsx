import { useEffect, useState, type CSSProperties } from "react";
import { Logo } from "@carraway/ui";
import "./marke.css";

export interface Marke {
  light: string | null;
  dark: string | null;
  logo: string | null;
}

export function useMarke(): Marke | undefined {
  const [marke, setMarke] = useState<Marke>();
  useEffect(() => {
    const controller = new AbortController();
    void import("./daten").then(m => m.ladeMarke(controller.signal)).then(setMarke).catch(() => undefined);
    return () => controller.abort();
  }, []);
  return marke;
}

export function markenFarben(marke?: Marke): CSSProperties {
  return { "--marke-hell": marke?.light, "--marke-dunkel": marke?.dark } as CSSProperties;
}

export function MarkenLogo({ logo, alt }: { logo?: string | null | undefined; alt: string }) {
  const [fehler, setFehler] = useState<string>();
  return logo && fehler !== logo ? <img className="marken-logo" src={logo} alt={alt} onError={() => setFehler(logo)} /> : <Logo />;
}
