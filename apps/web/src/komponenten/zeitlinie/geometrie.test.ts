import { describe, expect, it } from "vitest";
import { achsenMarken, buendle, platziere, punktBis, skalen, treppe, zeitraumBeginn, type MarkenWunsch } from "./geometrie";

describe("Zeitraum und Treppe", () => {
  it("beginnt ein oder drei Jahre vor dem Stichtag oder beim frühesten Datum", () => {
    expect(zeitraumBeginn("j1", "2026-09-30", [])).toBe("2025-09-30");
    expect(zeitraumBeginn("j3", "2024-02-29", [])).toBe("2021-02-28");
    expect(zeitraumBeginn("alle", "2026-09-30", ["2023-01-05", "2022-03-01"])).toBe("2022-03-01");
  });

  it("behauptet zwischen zwei Werten keinen dritten", () => {
    const punkte = [{ datum: "2025-03-31" }, { datum: "2025-09-30" }];
    expect(punktBis(punkte, "2025-06-30")).toEqual(punkte[0]);
    expect(punktBis(punkte, "2025-01-01")).toBeUndefined();
    expect(treppe([{ x: 0, y: 10 }, { x: 50, y: 5 }], 100)).toEqual([{ x: 0, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 5 }, { x: 100, y: 5 }]);
  });
});

describe("Bündelung und Beschriftung", () => {
  it("fasst eng liegende Ereignisse zu einem Punkt beim wichtigsten zusammen", () => {
    const b = buendle([{ x: 10, y: 1, rang: 1 }, { x: 18, y: 2, rang: 5 }, { x: 80, y: 3, rang: 1 }], 26);
    expect(b.map((x) => [x.x, x.ereignisse.length])).toEqual([[18, 2], [80, 1]]);
  });

  it("lässt keine zwei Punkte übereinander stehen", () => {
    const b = buendle([{ x: 0, y: 0, rang: 1 }, { x: 25, y: 0, rang: 5 }, { x: 30, y: 0, rang: 1 }], 26);
    expect(b.map((x) => x.ereignisse.length)).toEqual([3]);
  });

  const wunsch = (id: string, x: number, y: number, rang: number): MarkenWunsch => ({ id, x, y, rang, titel: "Höchster Wert", zusatz: "4,53 Mio. €" });

  it.each([390, 720, 1440])("bleibt bei %i px in der Fläche, auch an beiden Rändern, und überlappt nicht", (breite) => {
    const wuensche = [wunsch("a", 8, 150, 3), wunsch("b", breite - 8, 150, 2), wunsch("c", 20, 150, 1), wunsch("d", breite / 2, 60, 1)];
    const marken = platziere(wuensche, breite, 260, wuensche, []);
    expect(marken.map((m) => m.id)).toContain("a");
    expect(marken.map((m) => m.id)).toContain("b");
    for (const m of marken) {
      expect(m.links).toBeGreaterThanOrEqual(0);
      expect(m.links + m.breite).toBeLessThanOrEqual(breite);
      expect(m.oben).toBeGreaterThanOrEqual(0);
      for (const n of marken) if (n !== m) expect(m.links + m.breite <= n.links || n.links + n.breite <= m.links || m.oben + m.hoehe <= n.oben || n.oben + n.hoehe <= m.oben).toBe(true);
    }
  });

  it("verdeckt die Linie nicht und lässt Beschriftungen ohne freien Platz weg", () => {
    const linie = [{ x: 0, y: 100 }, { x: 390, y: 100 }];
    const [marke] = platziere([wunsch("a", 200, 100, 1)], 390, 260, [], linie);
    expect(marke!.oben + marke!.hoehe < 100 || marke!.oben > 100).toBe(true);
    expect(platziere([wunsch("a", 200, 20, 1)], 390, 40, [{ x: 200, y: 20 }], [])).toEqual([]);
  });

  it("führt keinen Stiel durch eine andere Beschriftung", () => {
    const marken = platziere([wunsch("a", 200, 200, 3), wunsch("b", 200, 80, 2), wunsch("c", 230, 180, 1)], 600, 300, [], []);
    for (const m of marken) {
      const ende = m.ueber ? m.oben + m.hoehe : m.oben;
      for (const n of marken) if (n !== m) expect(m.x > n.links && m.x < n.links + n.breite && Math.min(m.y, ende) < n.oben + n.hoehe && Math.max(m.y, ende) > n.oben).toBe(false);
    }
  });

  it("setzt Achsenmarken mit Abstand", () => {
    const x = skalen({ breite: 390, hoehe: 200, links: 0, rechts: 0, oben: 0, unten: 0 }, "2018-01-01", "2026-09-30", 1).x;
    const marken = achsenMarken("2018-01-01", "2026-09-30", x);
    for (let i = 1; i < marken.length; i++) expect(x(marken[i]!.datum) - x(marken[i - 1]!.datum)).toBeGreaterThanOrEqual(56);
  });
});
