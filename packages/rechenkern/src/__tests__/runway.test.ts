import { describe, expect, it } from "vitest";
import { berechnePortfolioRunway, berechnePortfolioRunwayMitVorquartal } from "../runway.js";

const saldo = { id: "saldo", schluessel: "liquiditaet", periodeBeginn: "2025-03-01", periodeEnde: "2025-03-31", wert: "120000", einheit: "EUR" };
const monate = [
  ["2025-03-01", "2025-03-31", "15000"],
  ["2025-02-01", "2025-02-28", "10000"],
  ["2025-01-01", "2025-01-31", "5000"],
].map(([beginn, ende, wert], i) => ({ id: String(i), schluessel: "mittelabfluss_monat", periodeBeginn: beginn!, periodeEnde: ende!, wert: wert!, einheit: "EUR" }));

describe("Runway", () => {
  it("verwendet den durchschnittlichen Mittelabfluss von drei Monaten", () => {
    expect(berechnePortfolioRunway([saldo, ...monate])).toMatchObject({
      months: "12.00", asOfDate: "2025-03-31", sourceIds: ["saldo", "0", "1", "2"],
    });
  });
  it("bleibt bei Lücken und gemischten Währungen offen", () => {
    expect(berechnePortfolioRunway([saldo, ...monate.slice(1)])).toBeNull();
    expect(berechnePortfolioRunway([{ ...saldo, einheit: "CHF" }, ...monate])).toBeNull();
  });
  it("rechnet den Runway des Vorquartals nur aus Werten bis drei Monate vor dem Kontostand", () => {
    const frueher = { ...saldo, id: "saldo-q4", periodeBeginn: "2024-12-01", periodeEnde: "2024-12-31", wert: "150000" };
    const herbst = [
      ["2024-12-01", "2024-12-31", "10000"],
      ["2024-11-01", "2024-11-30", "10000"],
      ["2024-10-01", "2024-10-31", "10000"],
    ].map(([beginn, ende, wert], i) => ({ id: `h${i}`, schluessel: "mittelabfluss_monat", periodeBeginn: beginn!, periodeEnde: ende!, wert: wert!, einheit: "EUR" }));
    const ergebnis = berechnePortfolioRunwayMitVorquartal([saldo, ...monate, frueher, ...herbst]);
    expect(ergebnis.aktuell?.months).toBe("12.00");
    expect(ergebnis.vorquartal).toMatchObject({ months: "15.00", asOfDate: "2024-12-31" });
    expect(berechnePortfolioRunwayMitVorquartal([saldo, ...monate]).vorquartal).toBeNull();
    expect(berechnePortfolioRunwayMitVorquartal(monate)).toEqual({ aktuell: null, vorquartal: null });
  });
});
