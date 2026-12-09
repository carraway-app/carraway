import { describe, expect, it } from "vitest";
import { aelterAlsMonate, anteiligerBerichtigungsabgang, bewertungsHinweise, bewertungsRueckvergleich, werthaltigkeit } from "../bewertungspruefung";

describe("Prüfungen zur Bewertungsrunde", () => {
  const basis = { buchwert: "80", abschreibungen: "20", nebenkosten: "5", abschlag: false, downRound: false };
  it("verlangt ein Indiz bei der Abschreibung und deckelt die Zuschreibung", () => {
    expect(werthaltigkeit({ ...basis, fairValue: "70" })).toMatchObject({ grund: "no_discount_or_down_round", betrag: null, buchwert: "85.00" });
    expect(werthaltigkeit({ ...basis, fairValue: "70", downRound: true })).toMatchObject({ grund: "impairment_proposed", betrag: "15.00" });
    expect(werthaltigkeit({ ...basis, fairValue: "95" })).toMatchObject({ grund: "reversal_proposed", betrag: "-10.00" });
    expect(werthaltigkeit({ ...basis, fairValue: "120" })).toMatchObject({ grund: "reversal_proposed", betrag: "-20.00", anschaffungskosten: "105.00" });
    expect(werthaltigkeit({ ...basis, fairValue: null })).toMatchObject({ grund: "fair_value_missing", betrag: null });
    expect(werthaltigkeit({ ...basis, fairValue: "120", abschreibungen: "0" })).toMatchObject({ grund: "no_adjustment", betrag: null });
  });

  it("deckelt die Zuschreibung nach einem hälftigen Teilverkauf anhand des Restbestands", () => {
    const abgang = anteiligerBerichtigungsabgang("1000000", "0.5");
    expect(abgang.toFixed(2)).toBe("500000.00");
    expect(werthaltigkeit({ ...basis, buchwert: "615000", nebenkosten: 0, abschreibungen: abgang.toFixed(2), fairValue: "2230000" }))
      .toMatchObject({ anschaffungskosten: "1115000.00", betrag: "-500000.00" });
  });

  it("wertet Monats- und NAV-Grenzen strikt aus", () => {
    expect(aelterAlsMonate("2024-06-30", "2026-06-30", 24)).toBe(false);
    expect(aelterAlsMonate("2024-02-29", "2025-03-01", 12)).toBe(true);
    const e = { seit: "2024-06-29", stichtag: "2026-06-30", fairValue: "15", nav: "100", begruendungMonate: 12, grossMonate: 24, grossProzent: 15 };
    expect(bewertungsHinweise(e)).toMatchObject({ begruendungNoetig: true, grossePosition: false });
    expect(bewertungsHinweise({ ...e, fairValue: "15.01" })).toMatchObject({ grossePosition: true });
    expect(bewertungsHinweise({ ...e, nav: "0" })).toMatchObject({ navAnteil: null, grossePosition: false });
  });

  it("vergleicht beim Teilexit nur den veräußerten Anteil", () => {
    expect(bewertungsRueckvergleich("100", "40", "0.5")).toEqual({ vergleichswert: "50.00", differenz: "-10.00" });
    expect(bewertungsRueckvergleich(null, "40")).toEqual({ vergleichswert: null, differenz: null });
  });
});
