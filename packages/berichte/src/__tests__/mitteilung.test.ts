import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { berechneMitteilung, erzeugeMitteilung, mitteilungQuelle, verteileNachRest, type MitteilungsDaten } from "../index";

const basis: MitteilungsDaten = {
  fonds: { name: "Beispielfonds Test", kurzname: "BF T", waehrung: "EUR" },
  investor: "Muster Kapital",
  art: "abruf",
  valuta: "2026-03-31",
  betrag: "60000.01",
  fondsBetrag: "100000.01",
  anteil: "0.600000",
  referenz: "BF T / KA / 2026-03-31 / ABCD1234",
  erstelltAm: "2026-03-20T10:00:00Z",
  summen: { zusage: "600000.00", abgerufen: "60000.01", ausgeschuettet: "0.00", offeneZusage: "539999.99" },
  bank: { kontoinhaber: "Beispielfonds Test GmbH & Co. KG", bank: "Beispielbank", iban: "DE89370400440532013000", bic: "COBADEFFXXX" },
  anschrift: "Musterstraße 1\n20095 Hamburg",
  rechnung: berechneMitteilung({ art: "abruf", betrag: "60000.01", fondsBetrag: "100000.01" }),
};

async function text(bytes: Uint8Array) {
  const dokument = await getDocumentProxy(new Uint8Array(bytes));
  const ergebnis = await extractText(dokument, { mergePages: true });
  return { text: ergebnis.text.replace(/\s+/g, " "), seiten: ergebnis.totalPages };
}

describe("Mitteilung zu Kapitalabruf und Ausschüttung", () => {
  it("Deutsch: eine Seite mit Briefkopf, Fonds, Investor, Anteil, Zahlungsfrist, Verwendungszweck, Bankverbindung und Stand", async () => {
    const pdf = erzeugeMitteilung(basis, "de");
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    const { text: t, seiten } = await text(pdf);
    expect(seiten).toBe(1);
    for (const erwartet of ["Mitteilung zum Kapitalabruf", "Beispielfonds Test", "Muster Kapital", "60.000,01", "100.000,01", "60,0 %", "Zahlungsfrist", "31.03.2026", "BF T / KA / 2026-03-31 / ABCD1234", "Bankverbindung", "DE89 3704 0044 0532 0130 00", "COBADEFFXXX", "Musterstraße 1", "20095 Hamburg", "Von Ihnen zu überweisen", "539.999,99", "Abrufe bis dahin"]) {
      expect(t, erwartet).toContain(erwartet);
    }
    expect(t).not.toContain("ENTWURF"); // eine freigegebene Mitteilung ist kein Entwurf
    expect(t).not.toContain("wird vor dem Versand ergänzt");
  });

  it("zeigt Positionen und die Verrechnung mit offenen Beträgen und einer Ausschüttung als Rechenweg", async () => {
    const rechnung = berechneMitteilung({
      art: "abruf", betrag: "60000.01", fondsBetrag: "100000.01",
      positionen: [{ art: "anlage", betrag: "90000.01" }, { art: "verwaltungsverguetung", betrag: "7500.00" }, { art: "fondskosten", betrag: "2500.00" }],
      offen: "1000.00", gegenbetrag: { valuta: "2026-03-31", betrag: "12000.00" },
    });
    const { text: t, seiten } = await text(erzeugeMitteilung({ ...basis, rechnung }, "de"));
    expect(seiten).toBe(1);
    for (const erwartet of ["Rechenweg", "Anlage", "54.000,01", "Verwaltungsvergütung", "4.500,00", "Fondskosten", "1.500,00", "Zuzüglich offene Beträge früherer Abrufe", "1.000,00", "Abzüglich verrechnete Ausschüttung vom 31.03.2026", "12.000,00", "Von Ihnen zu überweisen", "49.000,01", "bleiben einzeln gebucht"]) {
      expect(t, erwartet).toContain(erwartet);
    }
    const { text: en } = await text(erzeugeMitteilung({ ...basis, rechnung }, "en"));
    for (const erwartet of ["Calculation", "Investments", "Management fee", "Fund expenses", "Plus outstanding amounts from earlier calls", "Less distribution of 31/03/2026 set off", "Amount for you to transfer", "49,000.01", "Payment deadline"]) {
      expect(en, erwartet).toContain(erwartet);
    }
  });

  it("Englisch: Ausschüttung mit Valuta und englischen Formaten", async () => {
    const rechnung = berechneMitteilung({ art: "ausschuettung", betrag: "12000.00", fondsBetrag: "20000.00", offen: "2000.00" });
    const { text: t } = await text(erzeugeMitteilung({ ...basis, art: "ausschuettung", betrag: "12000.00", fondsBetrag: "20000.00", bank: null, rechnung, summen: { ...basis.summen, ausgeschuettet: "12000.00" } }, "en"));
    for (const erwartet of ["Distribution notice", "Value date", "31/03/2026", "12,000.00", "20,000.00", "60.0%", "Distributed to date", "Payment reference", "Less outstanding amounts from earlier calls", "Amount paid out to you", "10,000.00"]) expect(t, erwartet).toContain(erwartet);
    expect(t).not.toContain("Bank details");
  });

  it("Namen und Verwendungszweck gehen als Daten in den Quelltext, nie als Typst-Code", () => {
    const quelle = mitteilungQuelle({ ...basis, investor: 'Böse "Kapital" #panic("x") \\ $', referenz: "#let x = 1" }, "de");
    expect(quelle).toContain(String.raw`investor: "Böse \"Kapital\" #panic(\"x\") \\ $"`);
    expect(quelle).toContain('"#let x = 1"');
    // und das PDF entsteht trotzdem (der Text ist Inhalt, kein Code)
    expect(() => erzeugeMitteilung({ ...basis, investor: 'Böse "Kapital" #panic("x") \\ $' }, "de")).not.toThrow();
  });
});

describe("Rechenweg der Mitteilung", () => {
  it("legt die Positionen auf den Anteil um; die Summe ist genau der gebuchte Anteil", () => {
    const r = berechneMitteilung({ art: "abruf", betrag: "333.33", fondsBetrag: "1000.00", positionen: [{ art: "anlage", betrag: "333.34" }, { art: "verwaltungsverguetung", betrag: "333.33" }, { art: "fondskosten", betrag: "333.33" }] });
    expect(r.positionen.map((p) => p.betrag)).toEqual(["111.11", "111.11", "111.11"]);
    expect(r).toMatchObject({ summe: "333.33", ergebnis: "333.33", richtung: "investor", offen: "0.00", gegenbetrag: null });
    expect(verteileNachRest("0.10", ["1", "1", "1"])).toEqual(["0.04", "0.03", "0.03"]);
    expect(verteileNachRest("-0.10", ["1", "1", "1"])).toEqual(["-0.04", "-0.03", "-0.03"]);
  });

  it("ohne Aufschlüsselung: eine Position mit dem ganzen Anteil", () => {
    expect(berechneMitteilung({ art: "abruf", betrag: "60.00", fondsBetrag: "100.00" }).positionen).toEqual([{ art: "anlage", betrag: "60.00" }]);
    expect(() => berechneMitteilung({ art: "abruf", betrag: "60.00", fondsBetrag: "100.00", positionen: [{ art: "anlage", betrag: "99.99" }] })).toThrow();
  });

  it("verrechnet beim Abruf offene Beträge und eine Ausschüttung, ohne negatives Ergebnis", () => {
    expect(berechneMitteilung({ art: "abruf", betrag: "1000.00", fondsBetrag: "2000.00", offen: "250.00", gegenbetrag: { valuta: "2026-01-01", betrag: "400.00" } }))
      .toMatchObject({ ergebnis: "850.00", richtung: "investor" });
    expect(berechneMitteilung({ art: "abruf", betrag: "1000.00", fondsBetrag: "2000.00", gegenbetrag: { valuta: "2026-01-01", betrag: "1500.00" } }))
      .toMatchObject({ ergebnis: "500.00", richtung: "fonds" });
    expect(berechneMitteilung({ art: "abruf", betrag: "1000.00", fondsBetrag: "2000.00", gegenbetrag: { valuta: "2026-01-01", betrag: "1000.00" } }))
      .toMatchObject({ ergebnis: "0.00", richtung: "keine" });
  });

  it("zieht bei der Ausschüttung offene Beträge ab; übersteigen sie die Ausschüttung, bleibt ein Rest beim Investor", () => {
    expect(berechneMitteilung({ art: "ausschuettung", betrag: "1000.00", fondsBetrag: "2000.00", offen: "300.00" })).toMatchObject({ ergebnis: "700.00", richtung: "fonds" });
    expect(berechneMitteilung({ art: "ausschuettung", betrag: "1000.00", fondsBetrag: "2000.00", offen: "1200.00" })).toMatchObject({ ergebnis: "200.00", richtung: "investor" });
    // Ein Gegenbetrag gilt nur beim Abruf.
    expect(berechneMitteilung({ art: "ausschuettung", betrag: "1000.00", fondsBetrag: "2000.00", gegenbetrag: { valuta: "2026-01-01", betrag: "1.00" } })).toMatchObject({ ergebnis: "1000.00", gegenbetrag: null });
  });
});
