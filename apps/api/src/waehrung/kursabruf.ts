import { eq } from "drizzle-orm";
import { kursImportEinstellung, type Db } from "@carraway/db";
import { Fachfehler } from "../fehler";
import { schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { holeEzbKurse, type AbrufOptionen } from "./ezb-abruf";
import { importiereKursdatei } from "./kursimport";

/**
 * Automatischer Kursimport: Der Worker holt täglich die Referenzkurse der EZB (Warteschlange `kurse-abruf`, Plan `KURSE_ABRUF_CRON`) und übernimmt sie über den
 * vorhandenen Dateiimport. Der Lauf tut nur etwas, wenn der Haken in Verwaltung → Wechselkurse gesetzt ist (Tabelle `kurs_import_einstellung`, Standard aus). Das
 * Ergebnis des letzten Laufs steht an derselben Zeile.
 */

export const KURSABRUF = "kurse-abruf";
/** Werktags nach der Veröffentlichung der Referenzkurse (gegen 16 Uhr mitteleuropäischer Zeit). */
export const KURSABRUF_STANDARD_PLAN = "15 17 * * 1-5";
export const KURSABRUF_ZEITZONE = "Europe/Berlin";

export interface KursAbrufStatus {
  aktiv: boolean;
  letzterLaufAm: string | null;
  letztesErgebnis: "ok" | "error" | null;
  letzterFehler: string | null;
  letzteNeue: number | null;
  letzteAbweichende: number | null;
}

export async function ladeKursAbrufStatus(tx: Pick<Tx, "select">): Promise<KursAbrufStatus> {
  const [z] = await tx.select().from(kursImportEinstellung).where(eq(kursImportEinstellung.id, 1));
  return {
    aktiv: z?.aktiv ?? false,
    letzterLaufAm: z?.letzterLaufAm?.toISOString() ?? null,
    letztesErgebnis: z?.letztesErgebnis === "ok" || z?.letztesErgebnis === "error" ? z.letztesErgebnis : null,
    letzterFehler: z?.letzterFehler ?? null,
    letzteNeue: z?.letzteNeue ?? null,
    letzteAbweichende: z?.letzteAbweichende ?? null,
  };
}

export interface KursAbrufLauf {
  /** `false`: der Haken ist nicht gesetzt, es wurde nichts abgerufen. */
  ausgefuehrt: boolean;
  neu: number;
  abweichend: number;
}

/** Ein Lauf des Workers. Fehler werden am Zustand vermerkt und weitergereicht (pg-boss wiederholt den Job). */
export async function fuehreKursAbrufAus(db: Db, optionen: AbrufOptionen & { jetzt?: Date } = {}): Promise<KursAbrufLauf> {
  const status = await lese(db, (tx) => ladeKursAbrufStatus(tx));
  if (!status.aktiv) return { ausgefuehrt: false, neu: 0, abweichend: 0 };
  const merke = (werte: Partial<typeof kursImportEinstellung.$inferInsert>) =>
    schreibe(db, "system", (tx) => {
      const satz = { letzterLaufAm: optionen.jetzt ?? new Date(), ...werte };
      return tx.insert(kursImportEinstellung).values({ id: 1, ...satz }).onConflictDoUpdate({ target: kursImportEinstellung.id, set: satz });
    });
  try {
    const abruf = await holeEzbKurse("taeglich", optionen);
    const ergebnis = await importiereKursdatei(db, "system", { inhalt: abruf.inhalt, dateiname: abruf.dateiname, vorschau: false });
    await merke({ letztesErgebnis: "ok", letzterFehler: null, letzteNeue: ergebnis.neu, letzteAbweichende: ergebnis.abweichendAnzahl });
    return { ausgefuehrt: true, neu: ergebnis.neu, abweichend: ergebnis.abweichendAnzahl };
  } catch (fehler) {
    await merke({ letztesErgebnis: "error", letzterFehler: fehler instanceof Fachfehler ? fehler.code : "unexpected_error", letzteNeue: 0, letzteAbweichende: 0 });
    throw fehler;
  }
}
