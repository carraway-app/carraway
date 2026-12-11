import { describe, expect, it } from "vitest";
import { FACHSEITEN } from "./fachseitenBereiche";
import { fachseiteAusPfad, fachseiteDerRoute } from "./fondsseiten";

describe("Fachseiten des Fonds", () => {
  it("die Erkennung im Router und die Bereiche nennen dieselben Seiten", () => {
    for (const teil of Object.keys(FACHSEITEN)) {
      expect(fachseiteAusPfad(`/funds/f1/${teil}`), teil).toBe(teil);
      expect(fachseiteDerRoute(`/funds/$fundId/${teil}`), teil).toBe(teil);
    }
    // Teile, die keine Fachseite sind, und Teile, die nur so anfangen.
    for (const pfad of ["/funds/f1", "/funds/f1/", "/funds/f1/metrics", "/funds/f1/scenarios", "/funds/f1/reportsx", "/vouchers", "/funds"]) expect(fachseiteAusPfad(pfad), pfad).toBeUndefined();
    expect(fachseiteAusPfad("/funds/f1/reports/templates")).toBe("reports");
    expect(fachseiteAusPfad("/funds/f1/capital-source/a/b/c")).toBe("capital-source");
  });
});
