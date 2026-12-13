import { describe, expect, it } from "vitest";
import { BEMERKUNGEN } from "../bemerkungen";

// Bemerkungen, die die Anwendung beim Buchen schreibt (Issue #712): Die deutsche Fassung ist zeichengleich zu den bisherigen Texten.
describe("Bemerkungen der Anwendung", () => {
  const de = BEMERKUNGEN.de;
  it("deutsch unverändert", () => {
    const e = { bezeichnung: "Tranche 2", reason: "Sanierung", datum: "2026-03-31", anteil: "0.5", grund: "Betrag falsch" };
    const kennung = `Verkauf zum ${e.datum} (Anteil ${e.anteil})`;
    expect([
      de.trancheZusage(e.bezeichnung), de.storno(e.grund), de.verzicht(e.reason), de.verkauf(e.datum, e.anteil), de.verkaeuferdarlehen(kennung), de.barzufluss(kennung),
      de.kapitalabgang, de.berichtigungsabgang, de.schlusszinsen, de.kaufpreisanpassung(e.grund), de.insolvenz, de.forderungErfuellt("treuhand"),
      de.zinslauf("2026-06-30", "2026-01-01", "2026-06-30", null), de.zinslauf("2026-06-30", "2026-01-01", "2026-06-30", "2026-12-31"),
      de.dealZusage, de.dealUebergang, de.darlehensvertragZusage,
      de.wandlung.zinsen("ausgezahlt"), de.wandlung.zinsen("gewandelt"), de.wandlung.zinsen("teilweise"), de.wandlung.zinsen("zurueckgezahlt"),
      de.wandlung.zinszahlung, de.wandlung.tilgung, de.wandlung.spitzenbetrag, de.wandlung.restZurueckgezahlt, de.wandlung.restErlassen,
      de.wandlung.zusage(de.wandlung.einzelheiten("1.000", "1.000,00", "9.000,00")), de.wandlung.einlage("(x)"),
    ]).toEqual([
      `Zusage für Tranche „${e.bezeichnung}“`, `Storno: ${e.grund}`, `Verzicht: ${e.reason}`, kennung, `Verkäuferdarlehen aus ${kennung}`, `${kennung}: Barzufluss`,
      "Abgang des Darlehenskapitals an den Erwerber", "Abgang der Wertberichtigung beim Verkauf", "Offene Zinsen bis zum Verkaufstag", `Kaufpreisanpassung: ${e.grund}`,
      "Insolvenz: Wertberichtigung auf null", "Forderung treuhand erfüllt",
      "Zinslauf zum 2026-06-30: Zinsen 2026-01-01 bis 2026-06-30", "Zinslauf zum 2026-06-30: Zinsen 2026-01-01 bis 2026-06-30, gestundet bis 2026-12-31",
      "Zusage aus dem Deal", "Übergang ins Portfolio", "Zusage aus Darlehensvertrag",
      "Wandlung: Zinsen bis zum Cut-off (werden ausgezahlt)", "Wandlung: Zinsen bis zum Cut-off (werden gewandelt)", "Wandlung: Zinsen bis zum Cut-off (teilweise gewandelt)",
      "Wandlung: Zinsen bis zum Cut-off (nicht gewandelt, werden zurückgezahlt)", "Wandlung: Zinsen zurückgezahlt", "Wandlung: Tilgung durch Wandlung in Anteile",
      "Wandlung: Spitzenbetrag ausgezahlt", "Wandlung: nicht gewandeltes Darlehen zurückgezahlt", "Wandlung: nicht gewandeltes Darlehen erlassen (Verzicht, ohne Geldfluss)",
      "Wandlung: Zusage aus Wandlung (1.000 Anteile, Nominal 1.000,00 €, Agio 9.000,00 €)", "Wandlung: Einlage aus Wandlung (x)",
    ]);
    expect(de.wandlung.zahlenformat).toBe("de-DE");
  });

  it("englisch ohne deutsche Wörter", () => {
    const en = BEMERKUNGEN.en;
    const texte = [en.trancheZusage("T"), en.storno("x"), en.kapitalabgang, en.insolvenz, en.forderungErfuellt("treuhand"), en.zinslauf("a", "b", "c", "d"), en.dealUebergang, en.wandlung.zinsen("teilweise"), en.wandlung.restErlassen];
    for (const text of texte) expect(text).not.toMatch(/Zusage|Storno|Abgang|Insolvenz|Forderung|Zinsen|Übergang|Wandlung|treuhand|gestundet/);
  });
});
