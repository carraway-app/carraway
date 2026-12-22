import type { FondsRolle } from "./rechte";
import type { NavigateOptions } from "@tanstack/react-router";
import { FACHSEITEN } from "./fachseitenBereiche";
import { eintragZuPfad, fondsSeite } from "./fondswahl";

/**
 * Ziel des Fonds-Umschalters oben in der Seitenleiste (Entscheidung 530): Der Zustand „Alle Fonds“ oder „Fonds X“ steht im Pfad. Der Wechsel führt auf
 * dieselbe Sache im anderen Zustand: von einer Liste über alle Fonds auf die Liste des Fonds und zurück, von einer Seite je Fonds auf dieselbe Seite im
 * anderen Fonds. Fehlt dort das Recht für den Bereich der Seite, öffnen sich die Stammdaten des Fonds (jede Rolle am Fonds darf sie sehen).
 */

type Darf = (mindest: FondsRolle, fondsId: string, bereich: string) => boolean;

export interface UmschalterOrt {
  /** Kennung der aktuellen Route im Router. */
  routeId: string | undefined;
  /** Suche der Adresse (für `seite` der Fondswahl). */
  search: Record<string, unknown>;
}

/** Listen über alle Fonds und ihre Seite je Fonds. */
const GESAMT_ZU_FONDS: Readonly<Record<string, string>> = {
  "/portfolio": "/funds/$fundId",
  "/valuations": "/funds/$fundId/valuation-round",
  "/metric-requests": "/funds/$fundId/metrics",
  "/reports": "/funds/$fundId/reports",
  "/filings": "/funds/$fundId/filings",
};

/** Seiten je Fonds (auch Details ohne Fonds im Pfad) und ihre Liste über alle Fonds. */
const FONDS_ZU_GESAMT: Readonly<Record<string, string>> = {
  "/funds/$fundId/": "/portfolio",
  "/funds/$fundId/valuation-round": "/valuations",
  "/funds/$fundId/metrics": "/metric-requests",
  "/funds/$fundId/reports": "/reports",
  "/funds/$fundId/reports/templates": "/reports",
  "/reports/$id": "/reports",
  "/funds/$fundId/filings": "/filings",
  "/filings/$id": "/filings",
};

/** Details ohne Fonds im Pfad: die Liste im Fonds, zu der sie gehören. */
const DETAIL_ZU_LISTE: Readonly<Record<string, string>> = {
  "/vouchers/$id": "/funds/$fundId/vouchers",
  "/interest-runs/$id": "/funds/$fundId/interest-runs",
  "/reports/$id": "/funds/$fundId/reports",
  "/filings/$id": "/funds/$fundId/filings",
  "/documents/$id": "/funds/$fundId/documents",
  "/funds/$fundId/capital-source/$metric/$movementId/$positionId": "/funds/$fundId/capital",
};

/** Seiten je Fonds, die unter dem Eintrag einer anderen Seite liegen (Bewertungsszenarien und Reserven unter Planung, Zinsstand unter Zinsen). */
const UNTER_EINTRAG: Readonly<Record<string, string>> = { "valuation-scenarios": "scenarios", reserves: "scenarios", interest: "interest-runs" };

/** Bereich, den eine Seite je Fonds zum Lesen braucht (Portfolio für die Seiten des Portfolios und der Erweiterungen). */
function bereichDer(route: string): string {
  const teil = /^\/funds\/\$fundId\/([^/]+)/.exec(route)?.[1];
  if (!teil) return "portfolio";
  // Seiten der Leiste (auch der Erweiterungen) mit demselben Bereich wie in der Fondswahl; übrige Fachseiten nach `FACHSEITEN`.
  const seite = fondsSeite(eintragZuPfad(teil));
  if (seite) return seite.bereich;
  if (Object.hasOwn(FACHSEITEN, teil)) return FACHSEITEN[teil]!;
  if (teil === "metrics") return "kennzahlen";
  if (teil === "interest") return "finanzen";
  return "portfolio";
}

/** Seite je Fonds für die Route, wenn das Recht reicht, sonst die Stammdaten des Fonds. */
function imFonds(route: string, fondsId: string, darf: Darf): NavigateOptions {
  const ziel = route === "/funds/$fundId/" ? "/funds/$fundId" : route;
  const teil = /^\/funds\/\$fundId\/([^/]+)/.exec(ziel)?.[1];
  const stufe = (teil ? fondsSeite(eintragZuPfad(teil))?.stufe : undefined) ?? "betrachter";
  return darf(stufe, fondsId, bereichDer(ziel))
    ? { to: ziel as never, params: { fundId: fondsId } as never, search: {} as never }
    : { to: "/funds/$fundId/settings", params: { fundId: fondsId }, search: {} };
}

/** Ziel des Umschalters für `fondsId` (ein Fonds) oder `null` („Alle Fonds“). */
export function umschalterZiel(ort: UmschalterOrt, fondsId: string | null, darf: Darf): NavigateOptions {
  const route = ort.routeId ?? "";
  // Listen, die den Fonds als Filter in der Suche halten.
  if (route === "/companies" || route === "/decision-proposals") return { to: route, search: fondsId ? { fondsId } : {} };
  if (fondsId === null) {
    const gesamt = FONDS_ZU_GESAMT[route];
    if (gesamt) return { to: gesamt as never, search: {} as never };
    const liste = DETAIL_ZU_LISTE[route] ?? route;
    const eintrag = /^\/funds\/\$fundId\/([^/]+)/.exec(liste)?.[1];
    const seite = eintrag ? eintragZuPfad(UNTER_EINTRAG[eintrag] ?? eintrag) : undefined;
    if (seite) return { to: "/funds", search: { seite } as never };
    // Übrige Seiten (auch der Fondsrahmen ohne Bereich): die Übersicht über alle Fonds.
    return route.startsWith("/funds/$fundId") || DETAIL_ZU_LISTE[route] ? { to: "/portfolio", search: {} } : { to: route as never, search: ort.search as never };
  }
  const jeFonds = GESAMT_ZU_FONDS[route];
  if (jeFonds) return imFonds(jeFonds === "/funds/$fundId" ? "/funds/$fundId/" : jeFonds, fondsId, darf);
  if (route === "/funds") {
    const seite = fondsSeite(typeof ort.search.seite === "string" ? ort.search.seite : undefined);
    if (seite) return imFonds(`/funds/$fundId/${seite.pfad}`, fondsId, darf);
  }
  const liste = DETAIL_ZU_LISTE[route] ?? (route.startsWith("/funds/$fundId/") ? route : undefined);
  if (liste) return imFonds(liste, fondsId, darf);
  return imFonds("/funds/$fundId/", fondsId, darf);
}
