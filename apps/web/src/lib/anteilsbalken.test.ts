import { describe, expect, it } from "vitest";
import { anteilsbalken, type BalkenRunde } from "./anteilsbalken";

const pos = (anteile: string, diesesFonds: boolean, id = diesesFonds ? "f" : "o") => ({ investor: { art: "organisation", id, name: id }, anteile, diesesFonds });

describe("anteilsbalken", () => {
  it("kumuliert die Positionen in zeitlicher Folge und rechnet den Rest als übrig", () => {
    const runden: BalkenRunde[] = [
      { id: "a", bezeichnung: "Series A", datum: "2023-01-31", anteileGesamtNach: "1000", positionen: [pos("100", true), pos("200", false)] },
      { id: "s", bezeichnung: "Seed", datum: "2021-05-31", anteileGesamtNach: "500", positionen: [pos("50", true), pos("50", false)] },
    ];
    const [seed, a] = anteilsbalken(runden);
    expect(seed).toMatchObject({ id: "s", fonds: 0.1, neu: 0.1, frueher: 0, uebrig: 0.8 });
    expect(a).toMatchObject({ id: "a", fonds: 0.15, neu: 0.2, frueher: 0.05, uebrig: 0.6 });
  });

  it("lässt Runden ohne Anteilszahl und Positionen weg und überschreitet nie 100 %", () => {
    const runden: BalkenRunde[] = [
      { id: "x", bezeichnung: "Darlehen", datum: "2020-01-01", anteileGesamtNach: null, positionen: [] },
      { id: "y", bezeichnung: "Seed", datum: "2021-01-01", anteileGesamtNach: "100", positionen: [pos("80", true), pos("40", false)] },
    ];
    const balken = anteilsbalken(runden);
    expect(balken.map((b) => b.id)).toEqual(["y"]);
    const b = balken[0]!;
    expect(b.fonds + b.neu + b.frueher + b.uebrig).toBeCloseTo(1);
    expect(b.uebrig).toBe(0);
  });
});
