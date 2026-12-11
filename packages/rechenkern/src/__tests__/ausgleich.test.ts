import { describe, expect, it } from "vitest";
import { berechneAusgleich, Decimal, type AusgleichEingabe, type AusgleichJeInvestor } from "../index.js";

/** Ausgleich bei weiteren Closings (Issue #615). Beträge und Investoren sind erfunden. */

const je = (liste: AusgleichJeInvestor[], feld: "kapital" | "kosten" | "zins" | "zahlung") => Object.fromEntries(liste.map((i) => [i.organisationId, i[feld].toFixed(2)]));
const summe = (liste: AusgleichJeInvestor[], feld: "kapital" | "kosten" | "zins" | "zahlung") => liste.reduce((s, i) => s.plus(i[feld]), new Decimal(0)).toFixed(2);

const erstesClosing: AusgleichEingabe = {
  wirksamAm: "2025-07-01",
  zusagenNach: [
    { organisationId: "A", zusage: "600000" },
    { organisationId: "B", zusage: "400000" },
    { organisationId: "C", zusage: "1000000" },
  ],
  posten: [
    { id: "abruf-1", art: "abruf", valuta: "2025-01-01", betrag: "100000", teile: { A: "60000", B: "40000" } },
    { id: "kosten-1", art: "kosten", valuta: "2025-01-01", betrag: "10000", teile: { A: "6000", B: "4000" } },
  ],
  zins: { satz: "0.05", methode: "act/365", bis: "2025-07-01", basis: "abrufe" },
};

describe("Ausgleich bei einem weiteren Closing", () => {
  it("stellt den neuen Investor wie vom ersten Closing an: Kapital, Kosten und Zins, je Art Summe 0", () => {
    const { wert, schritte } = berechneAusgleich(erstesClosing);
    expect(je(wert.investoren, "kapital")).toEqual({ A: "-30000.00", B: "-20000.00", C: "50000.00" });
    expect(je(wert.investoren, "kosten")).toEqual({ A: "-3000.00", B: "-2000.00", C: "5000.00" });
    // 50.000 × 5 % × 181 / 365 = 1.239,73; die Empfänger im Verhältnis ihrer Rückzahlung (30 : 20), größter Rest
    expect(je(wert.investoren, "zins")).toEqual({ A: "-743.84", B: "-495.89", C: "1239.73" });
    // Gezahlt werden Kapital und Zins; die Kosten werden nur umverteilt (die früheren Abrufe haben sie bereits finanziert).
    expect(je(wert.investoren, "zahlung")).toEqual({ A: "-30743.84", B: "-20495.89", C: "51239.73" });
    for (const feld of ["kapital", "kosten", "zins", "zahlung"] as const) expect(summe(wert.investoren, feld)).toBe("0.00");
    expect(wert.posten[0]!.zinsFormel).toBe("181 / 365 × 0.05");
    expect(schritte.find((s) => s.zeichen === "=")).toMatchObject({ wert: "51239.73" });
    expect(schritte.at(-1)).toMatchObject({ wert: "5000.00", quellen: ["kosten-1"] });
  });

  it("der Zins ändert weder Kapital noch Kosten; mit Basis Abrufe und Kosten trägt auch die Kostennachzahlung Zins", () => {
    const ohne = berechneAusgleich({ ...erstesClosing, zins: null }).wert.investoren;
    const mit = berechneAusgleich(erstesClosing).wert.investoren;
    expect(je(mit, "kapital")).toEqual(je(ohne, "kapital"));
    expect(je(mit, "kosten")).toEqual(je(ohne, "kosten"));
    expect(je(ohne, "zins")).toEqual({ A: "0.00", B: "0.00", C: "0.00" });
    const breit = berechneAusgleich({ ...erstesClosing, zins: { ...erstesClosing.zins!, basis: "abrufe_und_kosten" } }).wert.investoren;
    // 5.000 × 5 % × 181 / 365 = 123,97 zusätzlich
    expect(je(breit, "zins").C).toBe("1363.70");
    expect(summe(breit, "zins")).toBe("0.00");
  });

  it("ein vereinbarter Zinsbeginn verkürzt den Zeitraum, die Zinsmethode zählt", () => {
    const ab = berechneAusgleich({ ...erstesClosing, zins: { ...erstesClosing.zins!, ab: "2025-04-01" } }).wert;
    expect(ab.posten[0]!.zinsFormel).toBe("91 / 365 × 0.05");
    const kaufmaennisch = berechneAusgleich({ ...erstesClosing, zins: { ...erstesClosing.zins!, methode: "30E/360" } }).wert;
    expect(kaufmaennisch.posten[0]!.zinsFormel).toBe("180 / 360 × 0.05");
    expect(je(kaufmaennisch.investoren, "zins").C).toBe("1250.00");
  });

  it("zwei weitere Closings: das zweite zählt den ersten Ausgleich genau einmal, danach ist die Abrufquote für alle gleich", () => {
    const erster = berechneAusgleich({ ...erstesClosing, zins: null }).wert;
    const nachErstem = (id: string) => Object.fromEntries(Object.entries(erster.posten.find((p) => p.id === id)!.differenz).map(([org, d]) => {
      const bisher = erstesClosing.posten.find((p) => p.id === id)!.teile[org] ?? 0;
      return [org, d.plus(bisher).toFixed(2)];
    }));
    expect(nachErstem("abruf-1")).toEqual({ A: "30000.00", B: "20000.00", C: "50000.00" });
    const zweiter = berechneAusgleich({
      wirksamAm: "2026-01-01",
      zusagenNach: [...erstesClosing.zusagenNach, { organisationId: "D", zusage: "500000" }],
      posten: [
        { id: "abruf-1", art: "abruf", valuta: "2025-01-01", betrag: "100000", teile: nachErstem("abruf-1") },
        { id: "abruf-2", art: "abruf", valuta: "2025-09-01", betrag: "200000", teile: { A: "60000", B: "40000", C: "100000" } },
      ],
      zins: { satz: "0.04", methode: "act/360", bis: "2026-01-01", basis: "abrufe" },
    }).wert;
    expect(je(zweiter.investoren, "kapital")).toEqual({ A: "-18000.00", B: "-12000.00", C: "-30000.00", D: "60000.00" });
    expect(summe(zweiter.investoren, "kapital")).toBe("0.00");
    expect(summe(zweiter.investoren, "zins")).toBe("0.00");
    // Abgerufen nach dem Ausgleich je Zusage: 300.000 / 2.500.000 = 12 % für alle
    const abgerufen = { A: 30000 + 60000 - 18000, B: 20000 + 40000 - 12000, C: 50000 + 100000 - 30000, D: 60000 };
    const zusagen = { A: 600000, B: 400000, C: 1000000, D: 500000 };
    for (const id of ["A", "B", "C", "D"] as const) expect(abgerufen[id] / zusagen[id]).toBeCloseTo(0.12, 10);
    // Zins für D: 20.000 × 4 % × 365 / 360 + 40.000 × 4 % × 122 / 360
    expect(je(zweiter.investoren, "zins").D).toBe(new Decimal(811.11).plus(542.22).toFixed(2));
  });

  it("ausgetretene Investoren behalten ihre Teile; der Rest wird auf den Cent nach den neuen Zusagen verteilt", () => {
    const { wert } = berechneAusgleich({
      wirksamAm: "2025-07-01",
      zusagenNach: [
        { organisationId: "A", zusage: "1" },
        { organisationId: "B", zusage: "1" },
        { organisationId: "C", zusage: "1" },
        { organisationId: "X", zusage: "0" },
      ],
      posten: [{ id: "abruf-1", art: "abruf", valuta: "2025-01-01", betrag: "1000.00", teile: { A: "450.00", B: "450.00", X: "100.00" } }],
      zins: null,
    });
    // 900,00 auf drei gleiche Zusagen: 300,00 je Investor; X behält seine 100,00
    expect(je(wert.investoren, "kapital")).toEqual({ A: "-150.00", B: "-150.00", C: "300.00", X: "0.00" });
    const ungerade = berechneAusgleich({
      wirksamAm: "2025-07-01",
      zusagenNach: [{ organisationId: "A", zusage: "1" }, { organisationId: "B", zusage: "1" }, { organisationId: "C", zusage: "1" }],
      posten: [{ id: "abruf-1", art: "abruf", valuta: "2025-01-01", betrag: "100.00", teile: { A: "50.00", B: "50.00" } }],
      zins: { satz: "0.05", methode: "act/365", bis: "2025-07-01", basis: "abrufe" },
    }).wert;
    // 100,00 / 3: 33,34 + 33,33 + 33,33 nach dem größten Rest in der Reihenfolge der Zusagen
    expect(je(ungerade.investoren, "kapital")).toEqual({ A: "-16.66", B: "-16.67", C: "33.33" });
    for (const feld of ["kapital", "zins", "zahlung"] as const) expect(summe(ungerade.investoren, feld)).toBe("0.00");
  });

  it("lehnt Posten ab dem Closing, fremde Investoren und unvollständige Aufteilungen ab", () => {
    expect(() => berechneAusgleich({ ...erstesClosing, posten: [{ ...erstesClosing.posten[0]!, valuta: "2025-07-01" }] })).toThrow(/nicht vor dem Closing/);
    expect(() => berechneAusgleich({ ...erstesClosing, posten: [{ ...erstesClosing.posten[0]!, teile: { A: "60000", X: "40000" } }] })).toThrow(/fehlt in den Zusagen/);
    expect(() => berechneAusgleich({ ...erstesClosing, posten: [{ ...erstesClosing.posten[0]!, teile: { A: "60000" } }] })).toThrow(/ergibt nicht den Betrag/);
    expect(() => berechneAusgleich({ ...erstesClosing, zins: { ...erstesClosing.zins!, bis: "2025-06-30" } })).toThrow(/Zinsende/);
  });
});
