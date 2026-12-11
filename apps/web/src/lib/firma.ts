/**
 * Einziger Weg zu einer Firma: Links auf die Beteiligung oder die Organisation eines Unternehmens entstehen hier. Ziel ist die Unternehmensakte
 * (`/companies/$organisationId?fonds=…`, Entscheidung 529), sobald die Organisation und der Fonds der Position bekannt sind oder, ohne Position, die
 * Art Unternehmen. Kennt der Aufrufer nur die Beteiligung oder nur eine Organisation ohne Art, führt der Link auf die frühere Adresse;
 * die Weiterleitung (`weiterleitungen.ts`) bringt ihn dann in die Akte am selben Ort.
 */

/** Was über die Firma bekannt ist: die Beteiligung (Position in einem Fonds), die Organisation, der Fonds der Position und die Art der Organisation. */
export interface FirmenVerweis {
  beteiligungId?: string | null | undefined;
  organisationId?: string | null | undefined;
  fondsId?: string | null | undefined;
  art?: string | null | undefined;
}

/** Suchparameter des Ziels (Ort in der Akte, Stichtag, Wissensstand …); nur die, die das Ziel kennt, wirken. */
export type FirmenSuche = Record<string, unknown>;

export type FirmenZiel =
  | { to: "/companies/$organisationId"; params: { organisationId: string }; search: FirmenSuche }
  | { to: "/investments/$id"; params: { id: string }; search: FirmenSuche }
  | { to: "/organizations/$id"; params: { id: string }; search: FirmenSuche };

/** Ziel eines Links auf die Firma; ohne Beteiligung und ohne Organisation wirft die Funktion (Programmierfehler). */
export function firmaZiel(verweis: FirmenVerweis, suche: FirmenSuche = {}): FirmenZiel {
  const { beteiligungId, organisationId, fondsId, art } = verweis;
  // Eine Position ohne ihren Fonds bliebe mehrdeutig (die Akte zeigte die erste Position): dann über die Beteiligung.
  if (organisationId && (fondsId || (!beteiligungId && art === "unternehmen"))) {
    return { to: "/companies/$organisationId", params: { organisationId }, search: { ...(fondsId ? { fonds: fondsId } : {}), ...suche } };
  }
  if (beteiligungId) return { to: "/investments/$id", params: { id: beteiligungId }, search: suche };
  if (organisationId) return { to: "/organizations/$id", params: { id: organisationId }, search: suche };
  throw new Error("firmaZiel: weder Beteiligung noch Organisation");
}
