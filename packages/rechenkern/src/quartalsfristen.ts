import { tageZwischen, type Datum } from "./datum.js";

/**
 * Fristen im Quartal je Fonds (Issue #683): Tage nach dem Quartalsende, bis zu denen Daten vorliegen, die Bewertung stehen, die Freigabe erfolgen und die
 * Meldung abgegeben sein soll. Ein Schritt ohne Angabe hat keine Frist. Erinnerungen oder Mails folgen daraus nicht.
 */
export const FRIST_SCHRITTE = ["daten", "bewertung", "freigabe", "meldung"] as const;
export type FristSchritt = (typeof FRIST_SCHRITTE)[number];

export interface Quartalsfristen {
  datenTage?: number | undefined;
  bewertungTage?: number | undefined;
  freigabeTage?: number | undefined;
  meldungTage?: number | undefined;
}

export interface Frist {
  schritt: FristSchritt;
  /** Fälligkeit als Kalenderdatum. */
  faelligAm: Datum;
  /** Tage von heute bis zur Fälligkeit; negativ, wenn überfällig, 0 am Tag der Fälligkeit. */
  tage: number;
}

function plusTage(datum: Datum, tage: number): Datum {
  const [j, m, t] = datum.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(j, m - 1, t + tage)).toISOString().slice(0, 10);
}

/** Fristen eines Quartals zum Stichtag (Quartalsende) in der Reihenfolge der Schritte. */
export function fristenImQuartal(stichtag: Datum, fristen: Quartalsfristen | null | undefined, heute: Datum): Frist[] {
  if (!fristen) return [];
  return FRIST_SCHRITTE.flatMap((schritt) => {
    const tage = fristen[`${schritt}Tage`];
    if (!tage) return [];
    const faelligAm = plusTage(stichtag, tage);
    return [{ schritt, faelligAm, tage: tageZwischen(heute, faelligAm) }];
  });
}

/** Die erste Frist, deren Schritt noch nicht erledigt ist, oder `null`. */
export function naechsteFrist(liste: Frist[], erledigt: ReadonlySet<FristSchritt>): Frist | null {
  return liste.find((f) => !erledigt.has(f.schritt)) ?? null;
}
