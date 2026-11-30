import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { umgebungAbfrage, type Umgebung } from "../api/anmeldung";
import { useT } from "../i18n";
import type { umgebungsTexte } from "../i18n/umgebung";

/** Das Band steht im Fluss über Inhalt und Kopf. Seine gemessene Höhe gilt auch bei Umbruch, Sprachwechsel und Schriftwechsel. */
export function Umgebungsband({ daten, texte }: {
  daten?: Pick<Umgebung, "umgebung" | "pseudonymisiert">;
  texte: typeof umgebungsTexte.de;
}) {
  const band = useRef<HTMLDivElement>(null);
  const art = daten && daten.umgebung !== "echt" ? daten.umgebung : null;
  const sichtbar = Boolean(art || daten?.pseudonymisiert);
  useEffect(() => {
    const element = band.current;
    if (!sichtbar || !element) return;
    const wurzel = document.documentElement;
    const setze = () => wurzel.style.setProperty("--umgebung-h", `${element.offsetHeight}px`);
    setze();
    const beobachter = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(setze);
    beobachter?.observe(element);
    if (!beobachter) window.addEventListener("resize", setze);
    return () => {
      beobachter?.disconnect();
      if (!beobachter) window.removeEventListener("resize", setze);
      wurzel.style.removeProperty("--umgebung-h");
    };
  }, [sichtbar]);
  if (!daten || !sichtbar) return null;
  const teile = [...(art ? [{ id: art, ...texte[art] }] : []),
    ...(daten.pseudonymisiert ? [{ id: "pseudonymisiert", ...texte.pseudonymisiert }] : [])];
  return (
    <div ref={band} className="app-umgebung" role="status" data-umgebung={art ?? "pseudonymisiert"}>
      {teile.map(teil => (
        <span key={teil.id} className="app-umgebung__teil" data-teil={teil.id}>
          <strong className="app-umgebung__titel">{teil.titel}</strong>
          <span>{teil.text}</span>
        </span>
      ))}
    </div>
  );
}

export function Umgebungsbanner() {
  const t = useT();
  const { data } = useQuery(umgebungAbfrage());
  return <Umgebungsband daten={data} texte={t.umgebung} />;
}
