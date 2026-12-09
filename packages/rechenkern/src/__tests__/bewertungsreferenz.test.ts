import { describe, expect, it } from "vitest";
import { niedrigererAnteilspreis, rundenreferenz } from "../bewertungsreferenz";

describe("Rundenreferenz", () => {
  it("summiert gehaltene Anteile und rundet den Gesamtwert auf Cent", () => {
    expect(rundenreferenz(["33", "17"], "3.3333")).toEqual({
      anteile: "50", preisJeAnteil: "3.3333", vorgeschlagen: "166.67",
    });
  });

  it("lässt fehlende Angaben offen und vergleicht Anteilspreise dezimal", () => {
    expect(rundenreferenz([], "3.3333").vorgeschlagen).toBeNull();
    expect(rundenreferenz(["50"], null).vorgeschlagen).toBeNull();
    expect(niedrigererAnteilspreis("1.2345", "1.2346")).toBe(true);
    expect(niedrigererAnteilspreis("1.2345", "1.2345")).toBe(false);
    expect(niedrigererAnteilspreis("1.2345", null)).toBeNull();
  });
});
