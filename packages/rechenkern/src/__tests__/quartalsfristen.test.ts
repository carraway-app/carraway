import { describe, expect, it } from "vitest";
import { fristenImQuartal, naechsteFrist } from "../quartalsfristen.js";

/** Fristen im Quartal je Fonds (Issue #683): Tage nach Quartalsende, ohne Angabe keine Frist. */
describe("Fristen im Quartal", () => {
  const fristen = { datenTage: 15, bewertungTage: 20, freigabeTage: 25 };

  it("rechnet Fälligkeit und verbleibende Tage je Schritt; Schritte ohne Frist fehlen", () => {
    expect(fristenImQuartal("2026-12-31", fristen, "2027-01-10")).toEqual([
      { schritt: "daten", faelligAm: "2027-01-15", tage: 5 },
      { schritt: "bewertung", faelligAm: "2027-01-20", tage: 10 },
      { schritt: "freigabe", faelligAm: "2027-01-25", tage: 15 },
    ]);
    expect(fristenImQuartal("2026-12-31", null, "2027-01-10")).toEqual([]);
    expect(fristenImQuartal("2026-12-31", {}, "2027-01-10")).toEqual([]);
  });

  it("zählt über Monatsenden und Schaltjahre; überfällige Fristen haben negative Tage", () => {
    expect(fristenImQuartal("2028-03-31", { meldungTage: 30 }, "2028-05-02")).toEqual([{ schritt: "meldung", faelligAm: "2028-04-30", tage: -2 }]);
    expect(fristenImQuartal("2027-12-31", { datenTage: 60 }, "2027-12-31")).toEqual([{ schritt: "daten", faelligAm: "2028-02-29", tage: 60 }]);
  });

  it("die nächste Frist ist die erste noch nicht erledigte", () => {
    const liste = fristenImQuartal("2026-12-31", fristen, "2027-01-18");
    expect(naechsteFrist(liste, new Set())).toEqual({ schritt: "daten", faelligAm: "2027-01-15", tage: -3 });
    expect(naechsteFrist(liste, new Set(["daten"]))).toEqual({ schritt: "bewertung", faelligAm: "2027-01-20", tage: 2 });
    expect(naechsteFrist(liste, new Set(["daten", "bewertung", "freigabe"]))).toBeNull();
  });
});
