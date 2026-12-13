import { eq } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { erstelleDb, kennzahlDefinition } from "../index";
import { TESTDB_URL } from "./hilfen";

const { db, pool } = erstelleDb(TESTDB_URL);
afterAll(() => pool.end());

const rueckrollen = new Error("Testdaten zurückrollen");
const basis = { katalogVersion: 1, bezeichnungDe: "Test", bezeichnungEn: "Test", einheit: "", typ: "text", kategorie: "finanzen", periodizitaet: "quartal", aggregation: "stand", gueltigAb: "2026-01-01" } as const;

it("Migration 0142: der Stand der Finanzierung ist Pflicht bei kurzem Runway (Bedingung an der Definition)", async () => {
  const versionen = await db.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, "finanzierungsstand"));
  expect(versionen.length).toBeGreaterThan(0);
  for (const d of versionen) expect(d.pflichtBedingung).toEqual({ art: "runway" });
});

it("Migration 0142: eine Bedingung nur ohne feste Pflicht, mit gültiger Art und nie auf die eigene Kennzahl", async () => {
  for (const [schluessel, pflicht, bedingung] of [
    ["test_m_pflicht", true, { art: "runway" }],
    ["test_m_selbst", false, { art: "metric", schluessel: "test_m_selbst" }],
    ["test_m_art", false, { art: "irgendwas" }],
    ["test_m_ohne", false, { art: "metric" }],
  ] as const) {
    await expect(db.transaction(async (tx) => {
      await tx.insert(kennzahlDefinition).values({ ...basis, schluessel, pflicht, pflichtBedingung: bedingung as never });
    }), schluessel).rejects.toThrow();
  }
  await expect(db.transaction(async (tx) => {
    await tx.insert(kennzahlDefinition).values({ ...basis, schluessel: "test_m_gut", pflichtBedingung: { art: "metric", schluessel: "liquiditaet" } });
    throw rueckrollen;
  })).rejects.toBe(rueckrollen);
});
