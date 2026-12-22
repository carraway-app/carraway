import { describe, expect, it } from "vitest";
import { kopfzahl, kurzeReihe } from "./Betrag";

const schmal = (s: string) => s.replace(/\s/g, " ");

describe("Kopfzahlen einer Reihe", () => {
  it("kürzt nur, wenn jede von null verschiedene Zahl mindestens eine Million ist, und nennt den genauen Wert", () => {
    expect(kurzeReihe(["4500000", "0", null])).toBe(true);
    expect(kurzeReihe(["4500000", "950000"])).toBe(false);
    const kurz = kopfzahl("4512345.67", "de", true);
    expect(schmal(kurz.wert)).toBe("4,5 Mio. €");
    expect(schmal(kurz.genau)).toBe("4.512.345,67 €");
    expect(schmal(kopfzahl("950000.4", "de", false).wert)).toBe("950.000 €");
  });
});
