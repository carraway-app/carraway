import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { erstelleDb, fonds, kennzahlDefinition } from "../index";
import { TESTDB_URL } from "./hilfen";

const { db, pool } = erstelleDb(TESTDB_URL);
afterAll(() => pool.end());

const rueckrollen = new Error("Testdaten zurückrollen");

it("Migration 0139: bestehende Fonds behalten die Runway-Schwellen 12 und 6 Monate und haben keine Fristen", async () => {
  await expect(db.transaction(async (tx) => {
    const [f] = await tx.insert(fonds).values({ name: "Fonds ohne Einstellung", kurzname: "FOE", vintage: 2026, zeichnungskapital: "1000000.00" }).returning();
    expect(f).toMatchObject({ runwayWarnungMonate: 12, runwayKritischMonate: 6, quartalsfristen: null });
    throw rueckrollen;
  })).rejects.toBe(rueckrollen);
});

it("Migration 0139: die kritische Schwelle liegt unter der Warnschwelle", async () => {
  for (const [warnung, kritisch] of [[6, 6], [9, 12], [61, 6], [12, 0]] as const) {
    await expect(db.transaction(async (tx) => {
      await tx.insert(fonds).values({ name: "Fonds mit falschen Schwellen", kurzname: "FFS", vintage: 2026, zeichnungskapital: "1000000.00", runwayWarnungMonate: warnung, runwayKritischMonate: kritisch });
    }), `${warnung}/${kritisch}`).rejects.toThrow();
  }
});

it("Migration 0139: der Katalog enthält den Stand der Finanzierung als quartalsweisen Freitext; erneutes Ausführen ändert nichts", async () => {
  const [d] = await db.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, "finanzierungsstand"));
  expect(d).toMatchObject({ typ: "text", periodizitaet: "quartal", pflicht: false, bezeichnungDe: "Stand der Finanzierung", bezeichnungEn: "Fundraising status" });
  const datei = new URL("../../drizzle/0139_abfragen-rueckmeldungen.sql", import.meta.url);
  const einfuegen = readFileSync(datei, "utf8").split("--> statement-breakpoint").find((teil) => teil.includes('INSERT INTO "kennzahl_definition"'));
  expect(einfuegen).toBeDefined();
  await db.execute(sql.raw(einfuegen!));
  expect(await db.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, "finanzierungsstand"))).toHaveLength(1);
});
