import { describe, expect, it } from "vitest";
import { formatAchsenwert, periodenartVon, quartalsendeBis, runwayZone, schwellenband } from "./kennzahlen";

describe("Schwellenband", () => {
  const katalog = { direction: "higher" as const, warning: "1200000", critical: "600000" };

  it("nimmt die eigene Regel vor dem Katalog und zeichnet ohne Schwellen nichts", () => {
    expect(schwellenband({ thresholds: katalog, thresholdOverride: null, periodizitaet: "monat" }, "monat")).toMatchObject({
      richtung: "higher", kritisch: [null, 600000], warnung: [600000, 1200000],
    });
    expect(schwellenband({ thresholds: katalog, thresholdOverride: { configuration: null }, periodizitaet: "monat" }, "monat")).toBeNull();
    expect(schwellenband({ thresholds: katalog, thresholdOverride: { configuration: { direction: "lower", warning: "10", critical: "20" } }, periodizitaet: "monat" }, "monat"))
      .toMatchObject({ richtung: "lower", warnung: [10, 20], kritisch: [20, null] });
  });

  it("gilt nur für Zeiträume der Bezugsperiode", () => {
    expect(schwellenband({ thresholds: katalog, periodizitaet: "monat" }, "quartal")).toBeNull();
    expect(schwellenband({ thresholds: { ...katalog, referencePeriod: "quarter" }, periodizitaet: "monat" }, "quartal")).not.toBeNull();
    expect(schwellenband({ thresholds: { ...katalog, critical: null }, periodizitaet: "quartal" }, "quartal")).toMatchObject({ kritisch: null, warnung: [null, 1200000] });
  });

  it("erkennt die Art eines Zeitraums und die Zone des Runways", () => {
    expect(periodenartVon("2026-07-01", "2026-09-30")).toBe("quartal");
    expect(periodenartVon("2026-09-01", "2026-09-30")).toBe("monat");
    expect(periodenartVon("2026-01-01", "2026-12-31")).toBe("jahr");
    expect([runwayZone(5.9), runwayZone(6), runwayZone(11.99), runwayZone(12)]).toEqual(["kritisch", "warnung", "warnung", "ruhig"]);
    // Schwellen des Fonds (Issue #682): Warnung ab 9 Monaten.
    expect([runwayZone(8.99, 9, 6), runwayZone(9, 9, 6), runwayZone(5.5, 9, 6)]).toEqual(["warnung", "ruhig", "kritisch"]);
  });

  it("rundet einen Stichtag auf das letzte Quartalsende", () => {
    expect(quartalsendeBis("2026-12-31")).toBe("2026-12-31");
    expect(quartalsendeBis("2026-11-15")).toBe("2026-09-30");
    expect(quartalsendeBis("2026-02-01")).toBe("2025-12-31");
    expect(quartalsendeBis("2026-06-30")).toBe("2026-06-30");
  });
});

describe("Achsenbeschriftung", () => {
  it("kürzt Tausender im Deutschen als Tsd., Millionen kompakt, Englisch unverändert kompakt", () => {
    expect(formatAchsenwert("betrag", 462_400, "EUR", "de")).toBe("462\u00a0Tsd.\u00a0€");
    expect(formatAchsenwert("betrag", 51_180, "EUR", "de")).toBe("51,2\u00a0Tsd.\u00a0€");
    expect(formatAchsenwert("zahl", 2_500, "", "de")).toBe("2,5\u00a0Tsd.");
    expect(formatAchsenwert("betrag", 4_600_000, "EUR", "de")).toMatch(/^4,6\sMio\.\s€$/);
    expect(formatAchsenwert("betrag", 462_400, "EUR", "en")).toBe("€462.4k");
    expect(formatAchsenwert("zahl", 35, "", "de")).toBe("35");
  });
});
