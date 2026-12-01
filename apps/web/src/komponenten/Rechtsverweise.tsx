import { useQuery } from "@tanstack/react-query";
import { umgebungAbfrage } from "../api/anmeldung";
import { useT } from "../i18n";

/**
 * Verweise auf Impressum, Datenschutzerklärung und optional Nutzungsbedingungen, nur soweit für die Installation hinterlegt (`GET /environment`).
 * Ohne Verweise erscheint nichts. Im ausgelieferten HTML stehen dieselben Verweise schon vor dem Start der Oberfläche.
 */
export function Rechtsverweise({ className }: { className?: string }) {
  const t = useT().rechtsverweise;
  const { data } = useQuery(umgebungAbfrage());
  const r = data?.rechtsverweise;
  const eintraege = [[r?.impressum, t.impressum], [r?.datenschutz, t.datenschutz], [r?.nutzungsbedingungen, t.nutzungsbedingungen]] as const;
  const sichtbar = eintraege.filter((e): e is readonly [string, string] => Boolean(e[0]));
  if (sichtbar.length === 0) return null;
  return (
    <nav className={`app-rechtsverweise${className ? ` ${className}` : ""}`} aria-label={t.beschriftung}>
      {sichtbar.map(([url, name]) => <a key={name} href={url} target="_blank" rel="noopener noreferrer">{name}</a>)}
    </nav>
  );
}
