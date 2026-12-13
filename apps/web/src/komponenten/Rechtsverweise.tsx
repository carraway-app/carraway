import { useQuery } from "@tanstack/react-query";
import { umgebungAbfrage } from "../api/anmeldung";
import { useT } from "../i18n";

/**
 * Verweise auf Impressum, Datenschutzerklärung und optional Nutzungsbedingungen, nur soweit für die Installation hinterlegt (`GET /environment`).
 * Ohne Verweise erscheint nichts. Im ausgelieferten HTML stehen dieselben Verweise schon vor dem Start der Oberfläche.
 */
export function Rechtsverweise({ className }: { className?: string }) {
  const t = useT().rechtsverweise;
  const sichtbar = useRechtsverweise();
  if (sichtbar.length === 0) return null;
  return (
    <nav className={`app-rechtsverweise${className ? ` ${className}` : ""}`} aria-label={t.beschriftung}>
      {sichtbar.map(([url, name]) => <a key={name} href={url} target="_blank" rel="noopener noreferrer">{name}</a>)}
    </nav>
  );
}

/** Hinterlegte Verweise als Paare aus Adresse und Namen (auch für das Kontomenü der Bereichsleiste). */
export function useRechtsverweise(): (readonly [string, string])[] {
  const t = useT().rechtsverweise;
  const r = useQuery(umgebungAbfrage()).data?.rechtsverweise;
  const eintraege = [[r?.impressum, t.impressum], [r?.datenschutz, t.datenschutz], [r?.nutzungsbedingungen, t.nutzungsbedingungen]] as const;
  return eintraege.filter((e): e is readonly [string, string] => Boolean(e[0]));
}
