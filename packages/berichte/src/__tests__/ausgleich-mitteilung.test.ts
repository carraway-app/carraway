import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { erzeugeAusgleichMitteilung, kontoauszugZeilenText, type AusgleichsMitteilungsDaten } from "../index";

/** Mitteilung zum Ausgleich bei weiteren Closings (Issue #615). Alle Daten sind erfunden. */

const neu: AusgleichsMitteilungsDaten = {
  fonds: { name: "Beispielfonds Test", kurzname: "BF T", waehrung: "EUR" },
  investor: "Muster Kapital",
  valuta: "2026-06-15",
  wirksamAm: "2026-06-01",
  zusage: "5000000.00",
  anteil: "0.333333",
  kapital: "333333.33",
  kosten: "3333.33",
  zins: "1132.42",
  zahlung: "334465.75",
  zinsAngaben: { satz: "0.04", methode: "act/365", ab: null, bis: "2026-06-01" },
  posten: [
    { art: "abruf", valuta: "2026-05-01", betrag: "1000000.00", differenz: "333333.33", zins: "1132.42", zinsFormel: "31 / 365 × 0.04" },
    { art: "kosten", valuta: "2026-05-15", betrag: "10000.00", differenz: "3333.33", zins: "0.00", zinsFormel: null },
  ],
  referenz: "BF T / AG / 2026-06-15 / ABCD1234",
  bank: { kontoinhaber: "Beispielfonds Test GmbH & Co. KG", bank: "Beispielbank", iban: "DE89370400440532013000", bic: "COBADEFFXXX" },
  anschrift: "Musterstraße 1\n20095 Hamburg",
  erstelltAm: "2026-06-16T10:00:00Z",
};

async function text(bytes: Uint8Array) {
  const dokument = await getDocumentProxy(new Uint8Array(bytes));
  return (await extractText(dokument, { mergePages: true })).text.replace(/\s+/g, " ");
}

describe("Mitteilung zum Ausgleich", () => {
  it("zeigt dem nachzahlenden Investor Kapital, Zins, Zahlung, umverteilte Kosten, Posten mit Zinsformel und die Bankverbindung", async () => {
    const pdf = erzeugeAusgleichMitteilung(neu, "de");
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    const t = await text(pdf);
    expect(t).toContain("Seite 1 von 1");
    for (const erwartet of ["Mitteilung zum Ausgleich", "Muster Kapital", "333.333,33", "1.132,42", "334.465,75", "3.333,33", "31 / 365 × 0.04", "Der Betrag ist zur Valuta auf die angegebene Bankverbindung zu überweisen", "DE89 3704 0044 0532 0130 00", "01.06.2026", "nicht wieder abrufbar"]) {
      expect(t, erwartet).toContain(erwartet);
    }
  });

  it("Englisch für einen bisherigen Investor: Auszahlung ohne Bankverbindung des Fonds", async () => {
    const t = await text(erzeugeAusgleichMitteilung({ ...neu, kapital: "-200000.00", kosten: "-2000.00", zins: "-679.45", zahlung: "-200679.45", posten: [] }, "en", { entwurf: true }));
    for (const erwartet of ["Equalization notice", "transferred to the investor's bank account", "200,679.45", "Equalization interest"]) expect(t, erwartet).toContain(erwartet);
    expect(t).not.toContain("DE89 3704");
  });

  it("benennt die Zeilen des Ausgleichs im Kapitalkontoauszug in beiden Sprachen", () => {
    expect(kontoauszugZeilenText("ausgleichKapital", "de")).toContain("Ausgleich weiterer Closings");
    expect(kontoauszugZeilenText("ausgleichszins", "en")).toBe("Equalization interest (positive paid, negative received)");
  });
});
