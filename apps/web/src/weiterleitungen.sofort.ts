/**
 * Teil der Weiterleitungstabelle (`weiterleitungen.ts`), den der Router schon beim Start braucht: frühere Suchparameter, die beim Prüfen der Suche
 * gelten, und die Frage, ob für eine Adresse überhaupt eine Weiterleitung gelten kann. Die Tabelle der Weiterleitungen selbst lädt der Router erst
 * dann nach; der Start ohne frühere Adresse braucht sie nicht.
 */

/**
 * Routen, die nur noch als frühere Adresse bestehen: Sie leiten immer weiter (die Fondslisten in den zuletzt gewählten Fonds, auch ohne `fondsId`).
 * Für alle übrigen Routen gilt eine Weiterleitung nur mit einem früheren Parameter in der Suche (`tab` oder `fondsId`, unter `/contacts` auch `objekt=deal` und `objekt=heute`).
 */
export const NUR_FRUEHERE_ADRESSEN: readonly string[] = ["/administration/mail", "/vouchers", "/interest-runs", "/accounting", "/reports/templates"];

/** Ob für Route und Suche eine Weiterleitung gelten kann (sonst lädt der Router die Tabelle nicht). `weiterleitungen.test.tsx` prüft das für jede Regel. */
export const kannWeiterleiten = (route: string, search: Record<string, unknown>): boolean =>
  NUR_FRUEHERE_ADRESSEN.includes(route) || search.tab !== undefined || search.fondsId !== undefined || (route === "/contacts" && (search.objekt === "deal" || search.objekt === "heute"));

/** Früherer Suchparameter einer Seite und seine Abbildung auf `tab` und `unter` (Form `alt` von `tabSuche`). */
export interface SuchAlias {
  id: string;
  /** Route, deren Suche den früheren Parameter liest. */
  route: string;
  name: string;
  abbildung: (wert: string) => { tab?: string; unter?: string };
}

export const SUCH_ALIASE: readonly SuchAlias[] = [
  { id: "buchhaltung-bereich", route: "/funds/$fundId/accounting", name: "bereich", abbildung: (b) => ({ tab: b }) },
  { id: "verwaltung-bereich", route: "/administration", name: "bereich", abbildung: (b) => ({ tab: b }) },
];

/** Der frühere Suchparameter einer Seite in der Form, die `tabSuche` erwartet. */
export function suchAlias(id: string): Pick<SuchAlias, "name" | "abbildung"> {
  const alias = SUCH_ALIASE.find((a) => a.id === id);
  if (!alias) throw new Error(`Unbekannter Such-Alias: ${id}`);
  return { name: alias.name, abbildung: alias.abbildung };
}
