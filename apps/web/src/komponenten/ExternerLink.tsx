import { sichereUrl } from "../lib/sichereUrl";

/**
 * Vom Nutzer eingegebene Adresse: nur http und https werden zum Link (in neuem Tab, ohne Rückbezug),
 * alles andere erscheint als einfacher Text.
 */
export function ExternerLink({ url, kurz = false }: { url: string; kurz?: boolean }) {
  const sicher = sichereUrl(url);
  return sicher ? (
    <a href={sicher} target="_blank" rel="noopener noreferrer" title={kurz ? url : undefined}>
      {kurz ? kurzeAdresse(sicher) : url}
    </a>
  ) : (
    <span>{url}</span>
  );
}

/** Domain ohne Protokoll und „www.“ (für Köpfe, `kurz`); Pfade bleiben nur erhalten, wenn sie mehr als „/“ sind. */
function kurzeAdresse(url: string): string {
  try {
    const u = new URL(url);
    const pfad = u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "");
    return u.hostname.replace(/^www\./, "") + pfad;
  } catch {
    return url;
  }
}
