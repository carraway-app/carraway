import type { IconKomponente } from "@carraway/ui";
import { useSearch } from "@tanstack/react-router";
import { useT } from "../i18n";
import { useObjektKontext } from "./kontextLeiste";

/** Eintrag einer Seite aus dem Kontomenü in der Seitenleiste. */
export interface KontoEintrag {
  id: string;
  label: string;
  icon: IconKomponente;
  pfad: string;
}

/**
 * Einstellungen und Hilfe zeigen in der Seitenleiste ihre eigenen Einträge statt der zuletzt gewählten Fachgebiete (wie die Verwaltung),
 * „Zurück“ führt zur Ausgangsseite, ohne bekannte Herkunft auf „Heute“.
 */
export function useKontoLeiste(titel: string, aktiv: string, eintraege: KontoEintrag[]): void {
  const t = useT();
  // Die Ausgangsseite bleibt beim Wechsel zwischen den Einträgen erhalten, damit „Zurück“ weiter dorthin führt.
  const { herkunft } = useSearch({ strict: false }) as { herkunft?: unknown };
  useObjektKontext({
    zurueck: { label: t.nav.zurueck, ziel: { to: "/today" } },
    pfad: [],
    aktivId: aktiv,
    gruppen: [{
      id: "konto",
      label: titel,
      items: eintraege.map(({ id, label, icon: Icon, pfad }) => ({ id, label, icon: <Icon />, ziel: { to: pfad as never, search: (typeof herkunft === "string" ? { herkunft } : {}) as never }, aktiv: () => false })),
    }],
  });
}
