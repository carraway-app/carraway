/**
 * Fachseiten eines Fonds unter `/funds/$fundId/…`, die nicht zum Portfolio gehören (Finanzen, Berichte, Meldungen, Fondsverwaltung). Sie liegen im
 * Fondsrahmen, zeigen aber dessen Kopf mit den Kennzahlen nicht: Der Kopf liest die Übersicht des Fonds (Bereich Portfolio), und die Seiten
 * bringen ihren eigenen Seitenkopf mit. Der Router braucht nur die Erkennung (Anfangsumfang); welchen Bereich eine Fachseite zum Lesen braucht,
 * steht in `fachseitenBereiche.ts` (`fondsseiten.test.ts` prüft, dass beide dieselben Seiten nennen).
 */
const MUSTER = /^\/funds\/[^/]+\/(vouchers|interest-runs|accounting|reports|settings|capital|investors|documents|journal|filings|capital-source|booking-matches)(?:\/|$)/;

/** Pfadteil der Fachseite zu einer Adresse (`/funds/x/vouchers` → `vouchers`); `undefined` für alle übrigen Adressen. */
export function fachseiteAusPfad(pfad: string): string | undefined {
  return MUSTER.exec(pfad)?.[1];
}

/** Pfadteil der Fachseite zu einer Kennung des Routers (`/funds/$fundId/vouchers` → `vouchers`). */
export function fachseiteDerRoute(routeId: string | undefined): string | undefined {
  return routeId?.startsWith("/funds/$fundId/") ? fachseiteAusPfad(routeId.replace("$fundId", "x")) : undefined;
}
