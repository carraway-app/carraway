import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FONDS_ID, rendereApp, spieleApi } from "../test/hilfen";

const schmal = (s: string | null | undefined) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");
const ereignis = (id: string, kategorie: string, datum: string, name: string | null, betrag: string) => ({ id, datum, kategorie, name, rundenname: null, betrag, vorherigerBetrag: null, organisationId: null, beteiligungId: null });
const daten = {
  stichtag: "2026-09-30",
  waehrung: "EUR",
  mitKapital: true,
  punkte: [
    { stichtag: "2026-06-30", portfoliowert: "1000000.00", nav: null },
    { stichtag: "2026-09-30", portfoliowert: "1500000.00", nav: "1600000.00" },
  ],
  ereignisse: [ereignis("a", "entry", "2025-01-15", "Alpha Energie", "500000.00"), ereignis("k", "distribution", "2026-08-01", null, "200000.00"), { ...ereignis("r", "round", "2026-09-01", "Alpha Energie", "0"), betrag: null, rundenname: "Serie A" }],
};

describe("Verlauf auf der Fondsübersicht", () => {
  it("zeigt Portfoliowert, Ereignisse mit Karte und Filter sowie die Tabelle mit denselben Werten", async () => {
    const api = spieleApi({ [`/api/v1/fonds/${FONDS_ID}/zeitlinie`]: { koerper: daten } });
    rendereApp(`/funds/${FONDS_ID}`);
    const nutzer = userEvent.setup();
    const bild = await screen.findByRole("img", { name: /Portfoliowert: 2 Quartalswerte/ });
    expect(schmal(bild.getAttribute("aria-label"))).toContain("auf 1.500.000 € am 30.09.2026");
    const abschnitt = within(bild.closest("section")!);
    const marken = within(abschnitt.getByRole("group", { name: /Ereignisse im Diagramm\. / }));
    await nutzer.click(marken.getByRole("button", { name: "15.01.2025, Einstieg: Alpha Energie" }));
    const karte = within(abschnitt.getByRole("region", { name: "Gewähltes Ereignis" }));
    expect(karte.getByText("Einstieg: Alpha Energie")).toBeTruthy();
    expect(karte.getByText(/Vor diesem Datum gibt es keine Bewertung/)).toBeTruthy();
    // Pfeil nach rechts wählt das nächste Ereignis, die Karte nennt Stichtag und Quelle
    await nutzer.keyboard("{ArrowRight}");
    expect(karte.getByText("Ausschüttung", { selector: ".app-zeitlinie__karte-titel" })).toBeTruthy();
    expect(schmal(karte.getByText(/Wert zum Stichtag/).textContent)).toBe("Wert zum Stichtag 30.06.2026: 1.000.000 € · Summe der letzten freigegebenen Bewertungen");
    expect(karte.getByRole("link", { name: "Zu den Kapitalkonten" })).toBeTruthy();

    await nutzer.click(abschnitt.getByRole("button", { name: "Abrufe und Ausschüttungen" }));
    expect(marken.queryByRole("button", { name: /Ausschüttung/ })).toBeNull();

    await nutzer.click(abschnitt.getByRole("button", { name: "Tabelle" }));
    expect(abschnitt.getByText("Runde: Alpha Energie, Serie A")).toBeTruthy();
    const werte = within(abschnitt.getAllByRole("table")[0]!);
    expect(werte.getAllByRole("row")).toHaveLength(3);
    expect(schmal(werte.getAllByRole("row")[2]!.textContent)).toContain("1.600.000 €");
    expect(api.anfragen("GET", `/api/v1/fonds/${FONDS_ID}/zeitlinie`).length).toBeGreaterThan(0);
  });

  it("sagt ohne Werte und Ereignisse, dass es noch nichts gibt", async () => {
    spieleApi();
    rendereApp(`/funds/${FONDS_ID}`);
    expect(await screen.findByText("Noch keine freigegebene Bewertung und kein Ereignis.")).toBeTruthy();
  });
});
