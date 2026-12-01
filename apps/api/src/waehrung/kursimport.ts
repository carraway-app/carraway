import { sql } from "drizzle-orm";
import type { Context } from "hono";
import { wechselkurs, type Db } from "@carraway/db";
import { Decimal } from "@carraway/rechenkern";
import { feldArray } from "../crm/felder";
import { Fachfehler } from "../fehler";
import { schreibe } from "../schreiben";
import { leseKursdatei } from "./kursdatei";

/**
 * Übernahme einer Kursdatei in die Kurstabelle: der eine Weg für den Dateiimport (`POST /exchange-rates/import`), den Abruf der EZB-Referenzkurse auf Knopfdruck
 * (`POST /exchange-rates/import/ecb`) und den geplanten Lauf des Workers. Der Abruf (`ezb-abruf.ts`) liefert nur den Text einer Kursdatei; gelesen, gefiltert und
 * geschrieben wird hier.
 */

export const MAX_NEUE_KURSE = 100_000;

export interface KursImportEingabe {
  inhalt: string;
  dateiname: string;
  /** Nur lesen und prüfen; erst mit `false` wird übernommen. */
  vorschau: boolean;
  /** Nur diese Währungen übernehmen (Quote bei EZB-Dateien); ohne Angabe alle. */
  waehrungen?: string[] | undefined;
  /** Nur Tage ab diesem Datum übernehmen. */
  ab?: string | undefined;
}

/**
 * Liest die Datei und prüft oder übernimmt die Kurse. Geschrieben werden nur Einträge, für die es noch keinen gültigen Kurs gibt; ein gleicher Kurs ist unverändert
 * (wiederholbar), ein abweichender wird gemeldet und nicht überschrieben: Änderungen sind Korrekturen von Hand mit Grund. `quelle` ist die Anfrage oder ein Akteur
 * wie `system` (Worker).
 */
export async function importiereKursdatei(db: Db, quelle: Context | string, e: KursImportEingabe) {
  const gelesen = leseKursdatei(e.inhalt);
  if (gelesen.eintraege.length === 0 && gelesen.fehler.length > 0) {
    throw new Fachfehler(400, "rate_file_invalid", "The rate file cannot be read.", { dateifehler: gelesen.fehler.slice(0, 20) });
  }
  const waehle = new Set(e.waehrungen ?? []);
  const kandidaten = gelesen.eintraege.filter((x) => (e.ab ? x.datum >= e.ab : true) && (waehle.size === 0 || waehle.has(x.quote) || waehle.has(x.basis)));
  const ergebnis = await schreibe(db, quelle, async (tx, protokoll) => {
    const vorhanden = new Map<string, string>();
    if (kandidaten.length > 0) {
      const tage = kandidaten.map((x) => x.datum).sort();
      const { rows } = await tx.execute<{ datum: string; basis: string; quote: string; kurs: string }>(sql`
        SELECT DISTINCT ON (datum, basis, quote) datum::text AS datum, basis, quote, kurs::text AS kurs FROM wechselkurs
        WHERE datum >= ${tage[0]!}::date AND datum <= ${tage[tage.length - 1]!}::date AND basis = ANY(${feldArray([...new Set(kandidaten.map((x) => x.basis))], "text")})
        ORDER BY datum, basis, quote, erfasst_am DESC, id DESC`);
      for (const r of rows) vorhanden.set(`${r.datum}|${r.basis}|${r.quote}`, r.kurs);
    }
    const neu: typeof kandidaten = [];
    const abweichend: { datum: string; basis: string; quote: string; kurs: string; vorhanden: string }[] = [];
    let unveraendert = 0;
    for (const k of kandidaten) {
      const v = vorhanden.get(`${k.datum}|${k.basis}|${k.quote}`);
      if (v === undefined) neu.push(k);
      else if (new Decimal(v).equals(k.kurs)) unveraendert++;
      else abweichend.push({ datum: k.datum, basis: k.basis, quote: k.quote, kurs: k.kurs, vorhanden: new Decimal(v).toFixed() });
    }
    if (neu.length > MAX_NEUE_KURSE) {
      throw new Fachfehler(400, "rate_file_invalid", `The file contains more than ${MAX_NEUE_KURSE} new rates; narrow it down by currencies and start date.`, { neu: neu.length });
    }
    if (!e.vorschau && neu.length > 0) {
      for (let i = 0; i < neu.length; i += 1000) {
        const block = neu.slice(i, i + 1000);
        const zeilen = await tx.insert(wechselkurs).values(block.map((k) => ({ datum: k.datum, basis: k.basis, quote: k.quote, kurs: k.kurs, quelle: "import" as const, quelleDatei: e.dateiname, erfasstVon: protokoll.akteur }))).returning({ id: wechselkurs.id });
        await protokoll.mehrere(zeilen.map((z, j) => ({ aktion: "importieren", tabelle: "wechselkurs", datensatzId: z.id, nachher: { ...block[j], quelleDatei: e.dateiname } })));
      }
    }
    return { neu: neu.length, unveraendert, abweichend, beispiele: neu.slice(0, 5) };
  });
  return {
    dateiname: e.dateiname,
    format: gelesen.format,
    zeilen: gelesen.zeilen,
    gelesen: gelesen.eintraege.length,
    ausgewaehlt: kandidaten.length,
    neu: ergebnis.neu,
    unveraendert: ergebnis.unveraendert,
    abweichend: ergebnis.abweichend.slice(0, 50),
    abweichendAnzahl: ergebnis.abweichend.length,
    dateifehler: gelesen.fehler.slice(0, 50),
    fehlerAnzahl: gelesen.fehler.length,
    beispiele: ergebnis.beispiele,
    uebernommen: !e.vorschau,
  };
}
