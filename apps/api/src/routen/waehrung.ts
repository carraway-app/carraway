import { pruefeFonds } from "../fonds-pruefung";
import { fondsAnApi } from "../fonds-vertrag";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { beteiligung, fonds, kursImportEinstellung, wechselkurs, type Db } from "@carraway/db";
import { Decimal } from "@carraway/rechenkern";
import { Fachfehler, fehlerAntwort } from "../fehler";
import { idParam, schreibe, textEingabe } from "../schreiben";
import { lese } from "../zeitlimit";
import { importiereKursdatei } from "../waehrung/kursimport";
import { holeEzbKurse } from "../waehrung/ezb-abruf";
import { ladeKursAbrufStatus } from "../waehrung/kursabruf";
import { ladeBeteiligungSicht, ladeFondsSicht } from "../waehrung/sicht";

/**
 * Währungen (Etappe 21): Kurstabelle (nur anhängend, Korrektur als neuer Eintrag), Kursimport aus einer Datei, optionaler Abruf der EZB-Referenzkurse (Knopf und geplanter Lauf), lokale Währung einer
 * Beteiligung und die Währungssicht auf Beteiligung und Fonds. Regeln und Rechenwege: `docs/currency.md`, Rechenkern `waehrung.ts`.
 */

const code = z.string().regex(/^[A-Z]{3}$/, "Three-letter currency code in uppercase (ISO 4217) expected");
const kursText = z.string().regex(/^\d{1,10}(\.\d{1,8})?$/, "Rate greater than zero with at most eight decimal places expected").refine((w) => Number(w) > 0, { message: "Rate greater than zero" });
const stand = z.iso.datetime({ offset: true });

const neuerKurs = z
  .object({
    datum: z.iso.date(),
    basis: code,
    quote: code,
    kurs: kursText,
    /** Beim Korrigieren: der bisher gültige Eintrag desselben Tages und Paares. */
    korrigiertKursId: z.uuid().optional(),
    grund: textEingabe(500).optional(),
  })
  .refine((w) => w.basis !== w.quote, { message: "Base and quote must differ", path: ["quote"] })
  .refine((w) => (w.korrigiertKursId === undefined) === (w.grund === undefined), { message: "Correction and reason go together", path: ["grund"] });

const kursListe = z.object({
  basis: code.optional(),
  quote: code.optional(),
  von: z.iso.date().optional(),
  bis: z.iso.date().optional(),
  stand: stand.optional(),
  alle: z.enum(["0", "1"]).default("0"),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

const importEingabe = z.object({
  /** Inhalt der Datei als Text (UTF-8); die Oberfläche liest die gewählte Datei im Browser. */
  inhalt: z.string().min(1).max(5_000_000),
  dateiname: z.string().trim().min(1).max(200),
  /** Nur lesen und prüfen (Standard); erst mit `false` wird übernommen. */
  vorschau: z.boolean().default(true),
  /** Nur diese Währungen übernehmen (Quote bei EZB-Dateien); ohne Angabe alle. */
  waehrungen: z.array(code).max(60).optional(),
  /** Nur Tage ab diesem Datum übernehmen. */
  ab: z.iso.date().optional(),
});

const ezbImportEingabe = z.object({
  /** Nur lesen und prüfen (Standard); erst mit `false` wird übernommen. */
  vorschau: z.boolean().default(true),
  /** Nur diese Währungen übernehmen; ohne Angabe alle. */
  waehrungen: z.array(code).max(60).optional(),
  /** Nur Tage ab diesem Datum übernehmen. */
  ab: z.iso.date().optional(),
});

const autoImportEingabe = z.object({ aktiv: z.boolean() });
/** Alle Zeilen mit Einstellung des automatischen Kursimports gehören zu dieser einen Zeile. */
const EINSTELLUNG_ID = "00000000-0000-0000-0000-000000000001";

const sichtAbfrage = z.object({ stichtag: z.iso.date().optional(), stand: stand.optional(), vergleich: code.optional() });

/** Mount unter `/exchange-rates`. */
export function wechselkursRouten(db: Db) {
  return new Hono()
    /** Gültige Kurse (je Tag und Paar der jüngste Eintrag bis zum Wissensstand) oder mit `alle=1` auch die ersetzten, neueste Tage zuerst. */
    .get("/", pruefeFonds("query", kursListe), async (c) => {
      const q = c.req.valid("query");
      const daten = await lese(db, async (tx) => {
        const { rows } = await tx.execute<Record<string, unknown>>(sql`
          SELECT * FROM (
            SELECT w.id, w.datum::text AS datum, w.basis, w.quote, w.kurs::text AS kurs, w.quelle::text AS quelle, w.quelle_datei AS "quelleDatei",
                   w.korrigiert_kurs_id AS "korrigiertKursId", w.grund, w.erfasst_von AS "erfasstVon", (to_json(w.erfasst_am) #>> '{}') AS "erfasstAm",
                   (w.id = (SELECT x.id FROM wechselkurs x WHERE x.datum = w.datum AND x.basis = w.basis AND x.quote = w.quote${q.stand ? sql` AND x.erfasst_am <= ${q.stand}::timestamptz` : sql``} ORDER BY x.erfasst_am DESC, x.id DESC LIMIT 1)) AS gilt
            FROM wechselkurs w
            WHERE true${q.basis ? sql` AND w.basis = ${q.basis}` : sql``}${q.quote ? sql` AND w.quote = ${q.quote}` : sql``}${q.von ? sql` AND w.datum >= ${q.von}::date` : sql``}${q.bis ? sql` AND w.datum <= ${q.bis}::date` : sql``}${q.stand ? sql` AND w.erfasst_am <= ${q.stand}::timestamptz` : sql``}
          ) t
          ${q.alle === "1" ? sql`` : sql`WHERE gilt`}
          ORDER BY datum DESC, basis, quote, "erfasstAm" DESC
          LIMIT ${q.limit}`);
        return rows.map((r) => ({ ...r, kurs: new Decimal(r.kurs as string).toFixed(), erfasstAm: new Date(r.erfasstAm as string).toISOString() }));
      });
      return c.json(fondsAnApi({ daten }), 200);
    })
    /** Währungen, zu denen es Kurse gibt (Auswahl der Vergleichswährung), mit dem jüngsten Tag je Währung. */
    .get("/currencies", async (c) => {
      const daten = await lese(db, async (tx) => {
        const { rows } = await tx.execute<{ waehrung: string; letzter: string }>(sql`
          SELECT w AS waehrung, max(datum)::text AS letzter FROM (SELECT basis AS w, datum FROM wechselkurs UNION ALL SELECT quote AS w, datum FROM wechselkurs) x GROUP BY w ORDER BY w`);
        return rows.map((r) => ({ waehrung: r.waehrung, letzterKurs: r.letzter }));
      });
      return c.json(fondsAnApi({ daten }), 200);
    })
    /**
     * Kurs von Hand erfassen. Gibt es für Tag und Paar schon einen gültigen Eintrag, ist eine Änderung eine Korrektur: `korrigiertKursId` nennt den bisher gültigen Eintrag
     * (409 `rate_exists` ohne), `grund` ist Pflicht. Der alte Eintrag bleibt unverändert in der Tabelle; Zahlungen und Bewertungen haben ihren Kurs festgehalten.
     */
    .post("/", pruefeFonds("json", neuerKurs), async (c) => {
      const e = c.req.valid("json");
      const neu = await schreibe(db, c, async (tx, protokoll) => {
        const { rows } = await tx.execute<{ id: string; kurs: string }>(sql`SELECT id, kurs::text AS kurs FROM wechselkurs WHERE datum = ${e.datum}::date AND basis = ${e.basis} AND quote = ${e.quote} ORDER BY erfasst_am DESC, id DESC LIMIT 1`);
        const gueltig = rows[0];
        if (gueltig && e.korrigiertKursId === undefined) throw new Fachfehler(409, "rate_exists", "An exchange rate already exists for this day and pair; a change is a correction with a reason.", { kursId: gueltig.id, kurs: new Decimal(gueltig.kurs).toFixed() });
        if (e.korrigiertKursId !== undefined && gueltig?.id !== e.korrigiertKursId) throw new Fachfehler(404, "rate_not_found", "The rate to correct is not the valid entry for this day and pair.");
        const [zeile] = await tx
          .insert(wechselkurs)
          .values({ datum: e.datum, basis: e.basis, quote: e.quote, kurs: e.kurs, quelle: "manuell", korrigiertKursId: e.korrigiertKursId ?? null, grund: e.grund ?? null, erfasstVon: protokoll.akteur })
          .returning();
        if (!zeile) throw new Error("Kurs nicht angelegt");
        await protokoll(e.korrigiertKursId ? "korrigieren" : "anlegen", "wechselkurs", zeile.id, gueltig ?? null, zeile);
        return zeile;
      });
      return c.json(fondsAnApi({ ...neu, kurs: new Decimal(neu.kurs).toFixed() }), 201);
    })
    /**
     * Kursdatei einlesen (EZB-Aufbau oder langer Aufbau, siehe `waehrung/kursdatei.ts`). Standard ist die Vorschau ohne Schreiben. Beim Übernehmen werden nur Einträge
     * geschrieben, für die es noch keinen gültigen Kurs gibt; ein gleicher Kurs ist unverändert (wiederholbar), ein abweichender wird gemeldet und nicht überschrieben:
     * Änderungen sind Korrekturen von Hand mit Grund.
     */
    .post("/import", pruefeFonds("json", importEingabe), async (c) => {
      const e = c.req.valid("json");
      const ergebnis = await importiereKursdatei(db, c, e);
      return c.json(fondsAnApi(ergebnis), e.vorschau ? 200 : 201);
    })
    /**
     * Kurshistorie der EZB-Referenzkurse abrufen und über denselben Weg wie eine Datei einlesen (Vorschau oder Übernahme, optional nach Währungen und Beginn
     * eingeschränkt). Das ist ausgehender Netzverkehr; Fehler der Quelle kommen als 502 `rate_source_unavailable` oder `rate_source_invalid`.
     */
    .post("/import/ecb", pruefeFonds("json", ezbImportEingabe), async (c) => {
      const e = c.req.valid("json");
      const abruf = await holeEzbKurse("historie");
      const ergebnis = await importiereKursdatei(db, c, { inhalt: abruf.inhalt, dateiname: abruf.dateiname, vorschau: e.vorschau, waehrungen: e.waehrungen, ab: e.ab });
      return c.json(fondsAnApi(ergebnis), e.vorschau ? 200 : 201);
    })
    /** Einstellung des automatischen Kursimports mit dem Ergebnis des letzten Laufs (nur globale Verwalter). */
    .get("/auto-import", async (c) => c.json(fondsAnApi(await lese(db, (tx) => ladeKursAbrufStatus(tx))), 200))
    /** Haken „Kurse automatisch importieren“ setzen oder entfernen. Standard ist aus; ohne Haken ruft der Worker nichts ab. */
    .put("/auto-import", pruefeFonds("json", autoImportEingabe), async (c) => {
      const { aktiv } = c.req.valid("json");
      await schreibe(db, c, async (tx, protokoll) => {
        const vorher = await ladeKursAbrufStatus(tx);
        if (vorher.aktiv === aktiv) return;
        const werte = { aktiv, geaendertAm: new Date() };
        await tx.insert(kursImportEinstellung).values({ id: 1, ...werte }).onConflictDoUpdate({ target: kursImportEinstellung.id, set: werte });
        await protokoll("aendern", "kurs_import_einstellung", EINSTELLUNG_ID, { aktiv: vorher.aktiv }, { aktiv });
      });
      return c.json(fondsAnApi(await lese(db, (tx) => ladeKursAbrufStatus(tx))), 200);
    });
}

const waehrungEingabe = z.object({ waehrung: code.nullable() });

/** Mount unter `/beteiligungen`: lokale Währung und Währungssicht einer Beteiligung. */
export function beteiligungWaehrungRouten(db: Db) {
  return new Hono()
    .get("/:id/currency-view", pruefeFonds("param", idParam, { query: sichtAbfrage }), pruefeFonds("query", sichtAbfrage), async (c) => {
      const { id } = c.req.valid("param");
      const q = c.req.valid("query");
      const sicht = await lese(db, (tx) => ladeBeteiligungSicht(tx, id, q));
      if (!sicht) return fehlerAntwort(c, 404, "investment_not_found", "Investment not found.");
      return c.json(fondsAnApi(sicht), 200);
    })
    /**
     * Lokale Währung der Beteiligung setzen (`null` = Fondswährung). Solange es lokale Beträge an Zahlungen oder Bewertungen gibt, lässt sie sich nicht ändern
     * (409 `currency_not_changeable`): Der festgehaltene Kurs gehört zu genau dieser Währung.
     */
    .put("/:id/currency", pruefeFonds("param", idParam), pruefeFonds("json", waehrungEingabe), async (c) => {
      const { id } = c.req.valid("param");
      const { waehrung } = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        const [vorher] = await tx.select().from(beteiligung).where(eq(beteiligung.id, id)).for("update");
        if (!vorher) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
        const [f] = await tx.select({ waehrung: fonds.waehrung }).from(fonds).where(eq(fonds.id, vorher.fondsId));
        const neu = waehrung === f?.waehrung ? null : waehrung;
        if ((vorher.waehrung ?? null) === neu) return { beteiligungId: id, waehrung: neu, fondsWaehrung: f?.waehrung ?? "EUR" };
        const { rows } = await tx.execute<{ n: number }>(sql`SELECT (SELECT count(*) FROM vorgang WHERE beteiligung_id = ${id} AND betrag_lokal IS NOT NULL) + (SELECT count(*) FROM bewertung WHERE beteiligung_id = ${id} AND wert_lokal IS NOT NULL) AS n`);
        if (Number(rows[0]?.n ?? 0) > 0) throw new Fachfehler(409, "currency_not_changeable", "The local currency can no longer be changed because local amounts are already recorded.");
        const [nachher] = await tx.update(beteiligung).set({ waehrung: neu }).where(and(eq(beteiligung.id, id))).returning();
        await protokoll("aendern", "beteiligung", id, { waehrung: vorher.waehrung }, { waehrung: nachher?.waehrung ?? null });
        return { beteiligungId: id, waehrung: nachher?.waehrung ?? null, fondsWaehrung: f?.waehrung ?? "EUR" };
      });
      return c.json(fondsAnApi(ergebnis), 200);
    });
}

/** Mount unter `/funds`: Währungssicht auf das Portfolio. */
export function fondsWaehrungRouten(db: Db) {
  return new Hono().get("/:id/currency-view", pruefeFonds("param", idParam, { query: sichtAbfrage }), pruefeFonds("query", sichtAbfrage), async (c) => {
    const { id } = c.req.valid("param");
    const q = c.req.valid("query");
    const sicht = await lese(db, async (tx) => {
      const [f] = await tx.select({ id: fonds.id }).from(fonds).where(eq(fonds.id, id));
      return f ? ladeFondsSicht(tx, id, q) : null;
    });
    if (!sicht) return fehlerAntwort(c, 404, "fund_not_found", "Fund not found.");
    return c.json(fondsAnApi(sicht), 200);
  });
}
