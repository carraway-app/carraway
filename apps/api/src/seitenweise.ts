import { z } from "zod";

/**
 * Seitenweises Laden fondsübergreifender Listen (Entscheidung 530): Die Liste ist fest sortiert, der Cursor trägt die Sortierwerte der letzten Zeile
 * einer Seite (undurchsichtig, Base64url). Die nächste Seite beginnt hinter genau dieser Zeile; so bleibt sie auch bei neuen Zeilen stabil.
 */

/** Art eines Sortierwerts: Kalendertag, Zeitpunkt (Text der Datenbank), Kennung oder freier Text (zum Beispiel ein Name). */
export type CursorArt = "datum" | "zeit" | "uuid" | "text";

const MUSTER: Record<CursorArt, (w: string) => boolean> = {
  datum: (w) => /^\d{4}-\d{2}-\d{2}$/.test(w),
  zeit: (w) => /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)?$/.test(w),
  uuid: (w) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(w),
  // Freier Text ohne Nullzeichen (Postgres lehnt es in Text ab).
  text: (w) => w.length <= 400 && !w.includes("\u0000"),
};

export const kodiereCursor = (werte: readonly string[]): string => Buffer.from(JSON.stringify(werte)).toString("base64url");

/** Die Sortierwerte aus dem Cursor; `null`, wenn er nicht genau zu den Arten passt (dann meldet die Abfrage einen Eingabefehler). */
export function dekodiereCursor(cursor: string, arten: readonly CursorArt[]): string[] | null {
  try {
    const wert: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(wert) && wert.length === arten.length && wert.every((w, i) => typeof w === "string" && MUSTER[arten[i]!](w))) return wert as string[];
  } catch {
    // ungültiger Cursor: als Eingabefehler gemeldet
  }
  return null;
}

/** Felder der Abfrage: Größe der Seite (1 bis 200) und Cursor. Ohne `limit` liefern bestehende Listen wie bisher alle Zeilen. */
export const seitenFelder = (arten: readonly CursorArt[]) => ({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z
    .string()
    .max(2000)
    .refine((c) => dekodiereCursor(c, arten) !== null, { message: "Invalid cursor" })
    .optional(),
});

/** Teilt die mit `limit + 1` geladenen Zeilen in die Seite und den Cursor der nächsten Seite (`null`: letzte Seite). */
export function seite<T>(zeilen: readonly T[], limit: number | undefined, schluessel: (zeile: T) => readonly string[]): { daten: T[]; naechsterCursor: string | null } {
  if (limit === undefined || zeilen.length <= limit) return { daten: [...zeilen], naechsterCursor: null };
  const daten = zeilen.slice(0, limit);
  return { daten, naechsterCursor: kodiereCursor(schluessel(daten.at(-1)!)) };
}
