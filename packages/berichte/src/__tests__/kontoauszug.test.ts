import ExcelJS from "exceljs";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { erzeugeKontoauszug, erzeugeKontoauszugExcel, type Kontoauszug, type KontoauszugDaten } from "../index";

const konto = (organisationId: string, investor: string, anteil: string, nav: string | null): Kontoauszug => ({
  organisationId,
  investor,
  anteil,
  zeilen: [
    { art: "zusage", gruppe: "uebersicht", betrag: "1000000.00" },
    { art: "abgerufen", gruppe: "uebersicht", betrag: "400000.00" },
    { art: "eingezahlt", gruppe: "uebersicht", betrag: "350000.00" },
    { art: "offen", gruppe: "uebersicht", betrag: "50000.00" },
    { art: "offeneZusage", gruppe: "uebersicht", betrag: "600000.00" },
    { art: "ausgeschuettet", gruppe: "uebersicht", betrag: "20000.00" },
    { art: "verwaltungsverguetung", gruppe: "uebersicht", betrag: "8000.00" },
    { art: "fondskosten", gruppe: "uebersicht", betrag: "1500.00" },
    { art: "navAnteil", gruppe: "uebersicht", betrag: nav },
  ],
  rechenweg: [
    { zeichen: "", bezeichnung: "Eingezahltes Kapital", wert: "350000.00" },
    { zeichen: "−", bezeichnung: "Ausschüttungen", wert: "20000.00" },
    { zeichen: "=", bezeichnung: "NAV-Anteil", wert: nav ?? "—" },
  ],
});

const daten: KontoauszugDaten = {
  fonds: { name: "Beispielfonds I", kurzname: "BF I", waehrung: "EUR", anschrift: "Beispielstraße 1\n20095 Hamburg" },
  stichtag: "2026-06-30",
  erstelltAm: "2026-07-02T10:00:00.000Z",
  konten: [konto("o1", "Beispiel Stiftung", "0.4", "345678.90"), konto("o2", "Muster Versorgungswerk", "0.6", null)],
};

async function text(bytes: Uint8Array) {
  const dokument = await getDocumentProxy(new Uint8Array(bytes));
  const ergebnis = await extractText(dokument, { mergePages: true });
  return { text: ergebnis.text.replace(/\s+/g, " "), seiten: ergebnis.totalPages };
}

describe("Kapitalkontoauszug (Issue #613)", () => {
  it("setzt eine Seite je Investor mit Stand und Fortschreibung, auf Deutsch", async () => {
    const { text: t, seiten } = await text(erzeugeKontoauszug(daten, "de"));
    expect(seiten).toBe(2);
    expect(t).toContain("Kapitalkontoauszug");
    expect(t).toContain("Beispiel Stiftung");
    expect(t).toContain("Muster Versorgungswerk");
    expect(t).toContain("Offene Zusage");
    expect(t).toContain("600.000,00");
    expect(t).toContain("345.678,90");
    expect(t).toContain("nicht bestimmbar");
    expect(t).toContain("Fortschreibung des Kontos");
    expect(t).toContain("Beispielstraße 1");
    expect(t).toContain("nur freigegebene Buchungen");
  });

  it("ist auf Englisch vollständig", async () => {
    const { text: t } = await text(erzeugeKontoauszug({ ...daten, konten: [daten.konten[0]!] }, "en"));
    expect(t).toContain("Capital account statement");
    expect(t).toContain("Unfunded commitment");
    expect(t).toContain("345,678.90");
    expect(t).toContain("Roll-forward of the account");
    expect(t).not.toContain("Offene Zusage");
  });

  it("schreibt dieselben Zahlen als Excel, eine Zeile je Investor", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await erzeugeKontoauszugExcel(daten, "de")) as unknown as ArrayBuffer);
    const blatt = wb.getWorksheet("Kapitalkonten")!;
    const kopf = (blatt.getRow(1).values as unknown[]).slice(1);
    expect(kopf).toEqual(["Investor", "Anteil", "Zusage", "Abgerufen", "Eingezahlt", "Abgerufen, noch nicht eingezahlt", "Offene Zusage", "Ausgeschüttet", "Verwaltungsvergütung (Anteil)", "Fondskosten (Anteil)", "NAV-Anteil"]);
    expect((blatt.getRow(2).values as unknown[]).slice(1)).toEqual(["Beispiel Stiftung", 0.4, 1000000, 400000, 350000, 50000, 600000, 20000, 8000, 1500, 345678.9]);
    expect(blatt.getRow(3).getCell(11).value).toBeNull();
    const schritte = wb.getWorksheet("Fortschreibung")!;
    expect(schritte.rowCount).toBe(7);
  });
});
