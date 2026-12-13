import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { aenderung, erstelleDb, fonds, fondsClosing } from "../index";
import { TESTDB_URL } from "./hilfen";

const { db, pool } = erstelleDb(TESTDB_URL);
afterAll(() => pool.end());

const rueckrollen = new Error("Testdaten zurückrollen");
const nachtrag = readFileSync(new URL("../../drizzle/0140_aenderung-closing-fonds.sql", import.meta.url), "utf8")
  .split("--> statement-breakpoint")
  .filter((teil) => /ALTER TABLE "aenderung"|UPDATE "aenderung"/.test(teil));

it("Migration 0140: Closing und Closing-Storno stehen beim Fonds; Altzeilen ohne Fonds werden nachgetragen", async () => {
  expect(nachtrag).toHaveLength(3);
  await expect(db.transaction(async (tx) => {
    const [f] = await tx.insert(fonds).values({ name: "Fonds mit Closing", kurzname: "FMC", vintage: 2026, zeichnungskapital: "1000000.00" }).returning();
    const [c] = await tx.insert(fondsClosing).values({ fondsId: f!.id, wirksamAm: "2026-06-01", erfasstVon: "system" }).returning();
    // Neue Zeilen: der Storno trägt keine Fonds-ID im Stand, der Trigger findet den Fonds über das Closing.
    const [storno] = await tx.insert(aenderung).values({ akteur: "system", aktion: "stornieren", tabelle: "fonds_closing_storno", datensatzId: c!.id, nachher: { closingId: c!.id, grund: "Test" } }).returning();
    expect(storno!.fondsId).toBe(f!.id);
    // Altzeile: protokolliert, bevor das Closing sichtbar war (wie vor der Migration ohne Fonds), danach nachgetragen.
    const spaeter = randomUUID();
    const [alt] = await tx.insert(aenderung).values({ akteur: "system", aktion: "stornieren", tabelle: "fonds_closing_storno", datensatzId: spaeter, nachher: { grund: "Test" } }).returning();
    expect(alt!.fondsId).toBeNull();
    await tx.insert(fondsClosing).values({ id: spaeter, fondsId: f!.id, wirksamAm: "2026-07-01", erfasstVon: "system" });
    for (const teil of nachtrag) await tx.execute(sql.raw(teil));
    expect((await tx.select({ fondsId: aenderung.fondsId }).from(aenderung).where(eq(aenderung.id, alt!.id)))[0]!.fondsId).toBe(f!.id);
    throw rueckrollen;
  })).rejects.toBe(rueckrollen);
});
