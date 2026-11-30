import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, auspacken } from "./client";
import { useApiMutation } from "./mutationen";

/**
 * Einrichtungsliste für Verwalter: Der Server leitet den Zustand der Schritte aus den Daten des Mandanten ab; die Anzeige (später erinnern,
 * schließen) gilt je Person. Die Abfrage lädt neu, wenn eine Schreibaktion gelingt, die Seite wechselt oder das Fenster wieder Fokus hat.
 */
export const onboardingSchluessel = ["onboarding"] as const;

const lade = () => auspacken(api.api.v1.onboarding.status.$get());
export type EinrichtungStand = Awaited<ReturnType<typeof lade>>;
export type EinrichtungSchritt = EinrichtungStand["steps"][number];
export type EinrichtungAktion = "snooze" | "close" | "reopen" | "welcome_seen";

export const einrichtungStand = () => queryOptions({ queryKey: onboardingSchluessel, queryFn: lade, staleTime: 0, retry: false });

/** Nur für globale Verwalter laden (`aktiv`); alle anderen rufen die Route nie auf. */
export const useEinrichtung = (aktiv: boolean) => useQuery({ ...einrichtungStand(), enabled: aktiv });

export const useEinrichtungAktion = () =>
  useApiMutation({
    aufruf: (action: EinrichtungAktion) => auspacken(api.api.v1.onboarding.preferences.$put({ json: { action } })),
    invalidiert: () => [onboardingSchluessel],
  });

/** Ist die Liste für diese Person gerade sichtbar? Ausgeblendet (später erinnern) und geschlossen blenden sie aus. */
export function einrichtungSichtbar(stand: EinrichtungStand, jetzt = Date.now()): boolean {
  const p = stand.preferences;
  return !p.closed && !(p.hiddenUntil && Date.parse(p.hiddenUntil) > jetzt);
}
