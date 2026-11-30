import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { erstelleDb } from "../index";
import { TESTDB_URL } from "./hilfen";

const { db, pool } = erstelleDb(TESTDB_URL);
afterAll(() => pool.end());

it("ordnet vorhandene Aufträge zu und erhält Inhalt, Status und Versuche", async () => {
  const migration = readFileSync(new URL("../../drizzle/0115_mailkanaele.sql", import.meta.url), "utf8");
  await db.transaction(async tx => {
    await tx.execute(sql`CREATE TEMP TABLE mail_auftrag (LIKE public.mail_auftrag INCLUDING DEFAULTS) ON COMMIT DROP`);
    await tx.execute(sql`ALTER TABLE mail_auftrag DROP COLUMN kanal`);
    await tx.execute(sql`INSERT INTO mail_auftrag (empfaenger, betreff, vorlage, erstellt_von, bezug_art, inhalt_verschluesselt, versuche)
      SELECT 'person@example.org', 'Test', vorlage, akteur, 'benutzer', 'versiegelt', 1 FROM (VALUES
      ('bericht_anforderung', 'benutzer'), ('einladung', 'benutzer'), ('einladung', 'operator'),
      ('passwort_zuruecksetzen', 'system')) v(vorlage, akteur)`);
    await tx.execute(sql`CREATE TEMP TABLE aenderung (LIKE public.aenderung INCLUDING DEFAULTS) ON COMMIT DROP`);
    await tx.execute(sql`WITH bestaetigung AS (
        INSERT INTO aenderung (akteur, aktion, tabelle, datensatz_id)
        VALUES ('verwalter', 'administrator_confirmed', 'benutzer', gen_random_uuid()) RETURNING datensatz_id, am
      ) INSERT INTO mail_auftrag (empfaenger, betreff, vorlage, erstellt_von, bezug_art, bezug_id, erstellt_am, inhalt_verschluesselt, versuche)
        SELECT 'admin@example.org', 'Test', 'einladung', 'verwalter', 'benutzer', datensatz_id::text, am, 'versiegelt', 1 FROM bestaetigung`);
    for (const schritt of migration.split("--> statement-breakpoint").slice(2)) await tx.execute(sql.raw(schritt));
    const { rows } = await tx.execute(sql`SELECT kanal FROM mail_auftrag WHERE inhalt_verschluesselt = 'versiegelt'
      AND versuche = 1 AND status = 'wartend' ORDER BY vorlage, erstellt_von`);
    expect(rows.map(r => r.kanal)).toEqual(["mandant", "mandant", "betreiber", "betreiber", "betreiber"]);
  });
});
