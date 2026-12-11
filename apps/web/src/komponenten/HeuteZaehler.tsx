import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { heuteAnzahl } from "../api/abfragen-kern";
import { CalendarCheckIcon } from "@carraway/ui";
import { useT } from "../i18n";

/** Kopfzeile: Zahl der Zeilen von Heute (offen für mich, Entscheidung 531), als Link auf Heute; überfällige färben die Zahl. */
export function HeuteZaehler() {
  const t = useT();
  const { data: z } = useQuery(heuteAnzahl);
  return (
    <Link to="/today" className="app-zaehler" aria-label={z ? t.nav.heuteZaehler(z.count, z.overdue) : t.nav.heute}>
      <CalendarCheckIcon size={16} />
      <span className="app-kopf__text">{t.nav.heute}</span>{" "}
      {z ? <span className={z.overdue > 0 ? "app-zaehler__zahl app-zaehler__zahl--ueberfaellig" : "app-zaehler__zahl"}>{z.count}</span> : null}
    </Link>
  );
}
