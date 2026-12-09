import { describe, expect, it } from "vitest";
import { berechnePortfolioRunway } from "../runway.js";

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
});
