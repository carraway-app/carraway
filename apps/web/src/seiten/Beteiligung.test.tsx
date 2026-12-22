import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BET_ID, FONDS_ID, ORG_A, ORG_B, beteiligungDaten, fehler, rendereApp, spieleApi, feldImStichtagMenue, unternehmensKopfDaten } from "../test/hilfen";

// Die frühere Adresse der Beteiligung öffnet die Unternehmensakte im Fonds der Position (Entscheidung 529); die Tests prüfen die Abschnitte der
// Position dort.
const url = `/investments/${BET_ID}`;
const verlaufUrl = `${url}?tab=valuation&subtab=history`;
const vorgaengeUrl = `${url}?tab=financing&subtab=transactions`;
const rundenUrl = `${url}?tab=financing`;
const RUNDEN_API = `/api/v1/organisationen/${ORG_A}/finanzierungsrunden`;
const rundenPosition = (id: string, art: "fonds" | "organisation", name: string, extra: Record<string, unknown> = {}) => ({
  id,
  investor: { art, id: art === "fonds" ? FONDS_ID : ORG_B, name },
  betrag: art === "fonds" ? "1000000.00" : "500000.00",
  anteile: art === "fonds" ? "81000" : "40500",
  rolle: art === "fonds" ? "lead" : "co",
  anteilsklasse: null,
  gezahlt: art === "fonds" ? null : "100000.00",
  offen: art === "fonds" ? null : "400000.00",
  buchungen: [] as unknown[],
  ...extra,
});
const rundenAntwort = (id: string, bezeichnung: string, datum: string, status: "entwurf" | "abgeschlossen") => ({
  id,
  organisationId: ORG_A,
  bezeichnung,
  datum,
  preMoney: "8000000.00",
  postMoney: "10000000.00",
  preisJeAnteil: "12.3457",
  anteileGesamtNach: "810000.0000",
  status,
  abgeschlossenAm: status === "abgeschlossen" ? "2026-03-16T08:00:00.000Z" : null,
  abgeschlossenVon: null,
  wiedergeoeffnetAm: null,
  wiedergeoeffnetVon: null,
  wiedereroeffnungGrund: null,
  positionen: [rundenPosition(`${id}-p1`, "fonds", "Beispielfonds I"), rundenPosition(`${id}-p2`, "organisation", "Beta Medizin")],
  pruefung: { volumen: "1500000.00", postMoneyErwartet: "10000000.00", anteileErwartet: "810000", anteileVergeben: "121500", abweichungen: [], schliessbar: true },
});
/** Zwei Runden: ein Entwurf (neuer) und eine abgeschlossene Seed-Runde. */
const MIT_RUNDEN = { [RUNDEN_API]: { koerper: { daten: [rundenAntwort("r2", "Serie A", "2025-06-30", "entwurf"), rundenAntwort("r1", "Seed", "2021-05-31", "abgeschlossen")] } } };
/** Orte der Beteiligung in der Seitenleiste (Objektkontext); Sichten eines Ortes sind Reiter, die beim Scrollen stehen bleiben. */
const verzeichnis = () => within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ }));
const eintrag = (name: string | RegExp) => verzeichnis().queryByRole("link", { name }) ?? screen.getByRole("tab", { name });
/** Die aktive Sicht: der gewählte Reiter des Ortes, sonst der aktive Ort der Leiste. */
const aktiv = () => {
  const reiter = document.querySelector('.cw-tabs--fest [role="tab"][aria-selected="true"]');
  if (reiter) return [reiter.textContent?.replace(/\s*\d+$/, "")];
  return verzeichnis().getAllByRole("link").filter((b) => b.getAttribute("aria-current") === "page").map((b) => b.textContent?.replace(/\d+$/, ""));
};
const schmal = (text: string | null) => (text ?? "").replace(/\s/g, " ");

describe("Beteiligung", () => {
  it("zeigt Kopf, Kennzahlen und die Reiter; die Übersicht ist der Standard", async () => {
    const api = spieleApi();
    rendereApp(url);

    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    // Fonds, Instrument und Status im Kopf
    const kopf = screen.getByRole("heading", { level: 1 }).closest("header")!;
    expect(within(kopf).getByRole("link", { name: "Beispielfonds I" }).getAttribute("href")).toBe("/funds/11111111-1111-4111-8111-111111111111");
    expect(kopf.textContent).toContain("Wandeldarlehen");
    expect((await feldImStichtagMenue("Stichtag", kopf)).value).toBe("2026-09-30");
    expect(within(kopf).getByText("Aktiv")).toBeTruthy();

    const kennzahlen = screen.getByRole("region", { name: "Kennzahlen" });
    expect(await screen.findByRole("heading", { level: 2, name: "Kapitalbewegung" })).toBeTruthy();
    for (const titel of ["Investiert", "Rückflüsse", "Bewertung", "Multiple", "IRR"]) expect(within(kennzahlen).getByText(titel)).toBeTruthy();
    const text = schmal(kennzahlen.textContent);
    expect(text).toContain("1,0 Mio. €");
    expect(text).toContain("250.000 €");
    expect(text).toContain("2,0 Mio. €");
    expect(text).toContain("2,25x");
    expect(text).toContain("12,3 %"); // IRR kommt als Bruch 0.1234
    // Die Akte gliedert die Abschnitte; die Lage ist der Standard
    expect(aktiv()).toEqual(["Lage"]);
    // Ohne Angaben im Pfad fragt die Seite ohne Parameter
    expect(api.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}`)[0]?.query.toString()).toBe("");
  });

  it("wechselt im Kopf der Seitenleiste zu einer anderen Beteiligung desselben Fonds und behält den Ort", async () => {
    spieleApi();
    spieleApi({ [`/api/v1/companies/${ORG_B}`]: { koerper: { ...unternehmensKopfDaten, id: ORG_B, name: "Beta Medizin", beteiligungen: [{ ...unternehmensKopfDaten.beteiligungen[0]!, id: "b2" }] } } });
    const { router } = rendereApp(`/investments/${BET_ID}?tab=valuation`);
    const nutzer = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    const leiste = within(await screen.findByRole("complementary", { name: "Seitenleiste" }));
    await nutzer.click(await leiste.findByRole("button", { name: /Beteiligung auswählen/ }));
    const menue = within(screen.getByRole("menu", { name: "Beteiligung auswählen" }));
    expect(menue.getAllByRole("menuitemradio").map((e) => e.textContent)).toEqual(["Alpha Energie", "Beta Medizin", "Gamma Logistik"]);
    expect(menue.getByRole("menuitemradio", { name: "Alpha Energie" }).getAttribute("aria-checked")).toBe("true");
    await nutzer.click(menue.getByRole("menuitemradio", { name: "Beta Medizin" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/companies/${ORG_B}`));
    expect(router.state.location.search).toMatchObject({ fonds: FONDS_ID, tab: "bewertung" });
  });

  it("gibt dem Diagramm eine Textfassung, endet am Stichtag und lässt sich als Tabelle lesen", async () => {
    spieleApi();
    rendereApp(verlaufUrl);
    const nutzer = userEvent.setup();
    const diagramm = await screen.findByRole("img", { name: /Bewertungen, von/ });
    // drei Bewertungen bis zum Stichtag, die vom 31.03.2027 gehört nicht dazu
    expect(schmal(diagramm.getAttribute("aria-label"))).toBe("3 Bewertungen, von 1.500.000 € am 30.09.2024 bis 2.000.000 € am 30.09.2026.");
    // ein Wertpunkt je Bewertung, dazwischen kein behaupteter Wert
    expect(diagramm.querySelectorAll(".app-zeitlinie__wertpunkt")).toHaveLength(3);
    // Die Seite hat weitere Diagramme mit eigener Umschaltung (Exit-Szenario): nur die des Bewertungsverlaufs bedienen
    const verlauf = within(screen.getByRole("heading", { level: 2, name: "Bewertungsverlauf" }).closest("section")!);
    await nutzer.click(verlauf.getByRole("button", { name: "Tabelle" }));
    const tabelle = within(screen.getAllByRole("region", { name: "Bewertungsverlauf" }).at(-1)!).getByRole("table");
    const zeilen = within(tabelle).getAllByRole("row");
    expect(zeilen).toHaveLength(4); // Kopf plus drei Stichtage
    expect(zeilen[2]!.textContent).toContain("Letzte Runde");
    expect(zeilen[2]!.textContent).toContain("Runde Serie A");
    expect(screen.queryByRole("img", { name: /Bewertungen, von/ })).toBeNull();
    expect(verlauf.getByRole("button", { name: "Tabelle" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("zeigt Diagramm, Textfassung, Einheit und Tabelle des Bewertungsverlaufs in Fondswährung", async () => {
    spieleApi({
      [`/api/v1/beteiligungen/${BET_ID}`]: {
        koerper: { ...beteiligungDaten, fonds: { ...beteiligungDaten.fonds, waehrung: "CHF" } },
      },
    });
    rendereApp(verlaufUrl);
    const nutzer = userEvent.setup();
    const diagramm = await screen.findByRole("img", { name: /Bewertungen, von/ });
    expect(schmal(diagramm.getAttribute("aria-label"))).toBe("3 Bewertungen, von 1.500.000 CHF am 30.09.2024 bis 2.000.000 CHF am 30.09.2026.");
    const verlauf = within(screen.getByRole("heading", { level: 2, name: "Bewertungsverlauf" }).closest("section")!);
    expect(verlauf.queryByText(/€/)).toBeNull();
    await nutzer.click(verlauf.getByRole("button", { name: "Tabelle" }));
    const zellen = within(screen.getAllByRole("region", { name: "Bewertungsverlauf" }).at(-1)!).getAllByRole("cell").map((z) => schmal(z.textContent));
    expect(zellen).toContain("2.000.000 CHF");
    expect(zellen.some((z) => z.includes("€"))).toBe(false);
  });

  it("zeigt die Werte der Bewertungsliste und die ersetzten Werte im Verlauf in Fondswährung", async () => {
    spieleApi({
      [`/api/v1/beteiligungen/${BET_ID}`]: {
        koerper: { ...beteiligungDaten, fonds: { ...beteiligungDaten.fonds, waehrung: "CHF" } },
      },
    });
    rendereApp(`${url}?tab=valuation`);
    const tabelle = await screen.findByRole("table", { name: "Bewertungen mit Status und Verlauf" });
    expect(schmal(within(tabelle).getByRole("cell", { name: /2\.200\.000/ }).textContent)).toBe("2.200.000 CHF");
    const text = schmal(tabelle.textContent);
    expect(text).toContain("Ersetzt bei der Freigabe die geltende Bewertung über 2.000.000 CHF");
    expect(text).toContain("Ersetzt die Bewertung über 1.800.000 CHF");
  });

  it("verknüpft Storno-Paare sichtbar, mit Text und Sprung zum Gegenstück", async () => {
    spieleApi();
    rendereApp(vorgaengeUrl);
    const nutzer = userEvent.setup();
    const tabelle = within(await screen.findByRole("region", { name: "Vorgänge" })).getByRole("table");
    const zeilen = within(tabelle).getAllByRole("row");
    expect(zeilen).toHaveLength(5);
    // Original: durchgestrichener Betrag, Hinweis „Storniert“ und Verweis auf den Storno
    expect(zeilen[2]!.querySelector("s")?.textContent).toMatch(/600\.000/);
    expect(zeilen[2]!.textContent).toContain("Storniert");
    expect(zeilen[3]!.textContent).toContain("Storno");
    expect(zeilen[3]!.textContent).toContain("Falscher Betrag");
    expect(schmal(zeilen[3]!.textContent)).toContain("-600.000 €");
    // Beträge stehen rechtsbündig in Zahlenzellen
    expect(within(zeilen[1]!).getAllByRole("cell")[4]!.className).toContain("cw-zahl");

    await nutzer.click(within(zeilen[3]!).getByRole("link", { name: "Zum Vorgang Auszahlung vom 30.06.2021" }));
    expect(within(tabelle).getAllByRole("row")[2]!.getAttribute("aria-current")).toBe("true");
    expect(within(tabelle).getAllByRole("row")[3]!.getAttribute("aria-current")).toBeNull();

    await nutzer.click(within(zeilen[2]!).getByRole("link", { name: "Zum Vorgang Auszahlung vom 15.07.2021" }));
    expect(within(tabelle).getAllByRole("row")[3]!.getAttribute("aria-current")).toBe("true");
  });

  it("verlinkt ein Storno nicht, wenn sein Gegenstück nicht in der Liste steht", async () => {
    const ohneOriginal = { ...beteiligungDaten, vorgaenge: beteiligungDaten.vorgaenge.filter((v) => v.id !== "v2") };
    spieleApi({ [`/api/v1/beteiligungen/${BET_ID}`]: { koerper: ohneOriginal } });
    rendereApp(vorgaengeUrl);
    const tabelle = within(await screen.findByRole("region", { name: "Vorgänge" })).getByRole("table");
    const storno = within(tabelle).getAllByRole("row").find((z) => z.textContent?.includes("Falscher Betrag"))!;
    expect(storno.textContent).toContain("Storno");
    expect(within(storno).queryByRole("link")).toBeNull();
  });

  it("zeigt Runden als Reiter oben und Details darunter, mit hervorgehobenem Fonds und den Co-Investoren", async () => {
    spieleApi(MIT_RUNDEN);
    rendereApp(rundenUrl);
    // Standard: die neueste abgeschlossene Runde; der Entwurf steht als neueste oben in der Liste
    const liste = within(await screen.findByRole("tablist", { name: "Runden" }));
    const eintraege = liste.getAllByRole("tab");
    expect(eintraege).toHaveLength(2);
    expect(eintraege[0]!.textContent).toContain("Serie A");
    expect(eintraege[0]!.textContent).toContain("Entwurf");
    expect(eintraege[0]!.getAttribute("aria-selected")).toBe("false");
    expect(eintraege[1]!.textContent).toContain("Seed");
    expect(eintraege[1]!.textContent).toContain("Abgeschlossen");
    expect(schmal(eintraege[1]!.textContent)).toContain("31.05.2021");
    expect(eintraege[1]!.getAttribute("aria-selected")).toBe("true");
    expect(aktiv()).toEqual(["Finanzierungsrunden"]);

    const runde = await screen.findByRole("article", { name: /Seed/ });
    expect(schmal(runde.textContent)).toContain("8.000.000,00 €");
    expect(schmal(runde.textContent)).toContain("12,3457 €");
    const zeilen = within(within(runde).getByRole("table")).getAllByRole("row");
    expect(zeilen).toHaveLength(4); // Kopf, zwei Positionen, Summenzeile
    // Der eigene Fonds ist markiert (aria-current und Text), der Co-Investor ist verlinkt
    expect(zeilen[1]!.getAttribute("aria-current")).toBe("true");
    expect(zeilen[1]!.textContent).toContain("Eigener Fonds");
    expect(zeilen[1]!.textContent).toContain("Lead");
    expect(zeilen[2]!.getAttribute("aria-current")).toBeNull();
    expect(within(zeilen[2]!).getByRole("link", { name: "Beta Medizin" }).getAttribute("href")).toMatch(/^\/organizations\//);
    expect(zeilen[2]!.textContent).toContain("Co-Investor");
    expect(schmal(zeilen[2]!.textContent)).toContain("400.000,00 €");

    // Die Auswahl wechselt die Details; die Runden stehen nie doppelt untereinander
    await userEvent.setup().click(eintraege[0]!);
    expect(await screen.findByRole("article", { name: /Serie A/ })).toBeTruthy();
    expect(screen.queryByRole("article", { name: /Seed/ })).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(eintraege[0]!.getAttribute("aria-selected")).toBe("true");
    expect(eintraege[1]!.getAttribute("aria-selected")).toBe("false");
  });

  it("zeigt in den Details die Felder der Runde, die Aktionen eines Entwurfs und den Zähler im Verzeichnis", async () => {
    spieleApi(MIT_RUNDEN);
    rendereApp(rundenUrl);
    const nutzer = userEvent.setup();
    expect(await screen.findByRole("tab", { name: /^Finanzierungsrunden\s*2$/ })).toBeTruthy();
    const liste = within(await screen.findByRole("tablist", { name: "Runden" }));
    await nutzer.click(liste.getByRole("tab", { name: /Serie A/ }));
    const runde = within(await screen.findByRole("article", { name: /Serie A/ }));
    expect(runde.getByRole("button", { name: "Runde abschließen" })).toBeTruthy();
    expect(runde.getByRole("button", { name: "Runde bearbeiten" })).toBeTruthy();
    expect(runde.getByRole("button", { name: "Position hinzufügen" })).toBeTruthy();
    expect(runde.getByRole("button", { name: "Entwurf löschen" })).toBeTruthy();
    await nutzer.click(runde.getByRole("button", { name: "Eigene Felder anzeigen: Serie A" }));
    expect(await screen.findByRole("heading", { name: "Eigene Felder: Serie A" })).toBeTruthy();
  });

  it("verlinkt den Deal und die Organisation", async () => {
    spieleApi();
    rendereApp(url);
    const deal = await screen.findByRole("link", { name: "Zum Deal: Alpha, Wachstum" });
    expect(deal.getAttribute("href")).toBe("/deals/d1");
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Alpha Energie" }).getAttribute("href")).toBe(`/companies/${ORG_A}`);
    // Deal und Organisation stehen auch in der Leiste unter „Verknüpft“.
    expect(verzeichnis().getByRole("link", { name: "Alpha, Wachstum" }).getAttribute("href")).toBe("/deals/d1");
  });

  it("öffnet die Herkunft einer Kennzahl mit den Rechenschritten", async () => {
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^IRR /, description: "Herkunft von IRR anzeigen" }));
    const dialog = await screen.findByRole("dialog", { name: "Herkunft von IRR" });
    const schritte = within(dialog).getAllByRole("listitem");
    expect(schritte).toHaveLength(3);
    expect(schritte[1]!.textContent).toContain("Bewertung als Endwert am 30.09.2026");
    expect(schritte[2]!.textContent).toContain("IRR der Beteiligung (XIRR, act/365)");
  });

  it("springt von den Kacheln Investiert, Rückflüsse und Bewertung zur Stelle; Multiple und IRR öffnen den Rechenweg", async () => {
    spieleApi();
    const { router } = rendereApp(url);
    const nutzer = userEvent.setup();
    // Die Kacheln stehen nur unter „Lage“: nach jedem Sprung führt der Eintrag dorthin zurück.
    const kacheln = async () => within(await screen.findByRole("region", { name: "Kennzahlen" }));
    const zurLage = async () => {
      await nutzer.click(eintrag(/^Lage/));
      await waitFor(() => expect(aktiv()).toEqual(["Lage"]));
      return kacheln();
    };
    let kennzahlen = await kacheln();
    expect(aktiv()).toEqual(["Lage"]);

    await nutzer.click(kennzahlen.getByRole("button", { name: /^Investiert/ }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "zahlungen", unter: "transaktionen" }));
    expect(aktiv()).toEqual(["Transaktionen"]);
    expect(await screen.findByRole("region", { name: "Vorgänge" })).toBeTruthy();

    expect(screen.queryByRole("region", { name: "Kennzahlen" })).toBeNull();
    kennzahlen = await zurLage();
    await nutzer.click(kennzahlen.getByRole("button", { name: /^Bewertung/ }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "bewertung" }));
    expect((router.state.location.search as Record<string, unknown>).unter).toBeUndefined();
    expect(aktiv()).toEqual(["Bewertungen"]);

    kennzahlen = await zurLage();
    await nutzer.click(kennzahlen.getByRole("button", { name: /^Rückflüsse/ }));
    await waitFor(() => expect(aktiv()).toEqual(["Transaktionen"]));

    kennzahlen = await zurLage();
    // Der Rechenweg bleibt als eigener Knopf in der Kachel erreichbar
    await nutzer.click(kennzahlen.getByRole("button", { name: "Exakten Betrag und Rechenweg für Bewertung anzeigen" }));
    expect(await screen.findByRole("dialog", { name: "Herkunft von Bewertung" })).toBeTruthy();
    await nutzer.keyboard("{Escape}");

    // Multiple und IRR haben keine eigene Stelle: die Kachel öffnet den Rechenweg und lässt den Bereich stehen
    await nutzer.click(kennzahlen.getByRole("button", { name: /^Multiple /, description: "Herkunft von Multiple anzeigen" }));
    expect(await screen.findByRole("dialog", { name: "Herkunft von Multiple" })).toBeTruthy();
    expect(aktiv()).toEqual(["Lage"]);
  });

  it("reicht Stichtag und Wissensstand an die API weiter und trägt sie in den Quartalsbericht", async () => {
    const api = spieleApi();
    rendereApp(`${url}?asOf=2026-06-30&knowledgeDate=2026-07-01T10:00:00Z`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    const anfrage = api.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}`)[0]!;
    expect(anfrage.query.get("stichtag")).toBe("2026-06-30");
    expect(anfrage.query.get("stand")).toBe("2026-07-01T10:00:00Z");
    expect(screen.getByText(/Ansicht mit dem Wissensstand/)).toBeTruthy();
    // Der Quartalsbericht steht im Menü „⋯“ des Kontextkopfs.
    fireEvent.click(screen.getByRole("button", { name: "Weitere Aktionen" }));
    const bericht = new URL(screen.getByRole("menuitem", { name: "Quartalsbericht (PDF, Entwurf)" }).getAttribute("href")!, "http://x");
    expect(bericht.pathname).toBe(`/api/v1/investments/${BET_ID}/reports/quarterly-report`);
    expect(bericht.searchParams.get("asOf")).toBe("2026-09-30"); // der Stichtag der Antwort
    expect(bericht.searchParams.get("knowledgeDate")).toBe("2026-07-01T10:00:00Z");
    expect(bericht.searchParams.get("language")).toBe("de");
    expect(bericht.searchParams.get("format")).toBe("pdf");
  });

  it("kennzeichnet aktuelle Beträge und Stichtagszahlen, auch nach Stichtagswechsel", async () => {
    const pfad = `/api/v1/beteiligungen/${BET_ID}`;
    const api = spieleApi({ [pfad]: ({ query }) => ({
      koerper: {
        ...beteiligungDaten,
        stichtag: query.get("stichtag") ?? beteiligungDaten.stichtag,
        kennzahlen: { ...beteiligungDaten.kennzahlen, bewertung: { ...beteiligungDaten.kennzahlen.bewertung, wert: "2345678.90" } },
      },
    }) });
    const { router } = rendereApp(url);
    expect(await screen.findByText("Kennzahlen zum 30.09.2026")).toBeTruthy();
    expect(await screen.findByText("Aktuell · alle Vorgänge")).toBeTruthy();

    fireEvent.change(await feldImStichtagMenue(), { target: { value: "2026-06-30" } });
    expect(router.state.location.search).toEqual({ fonds: FONDS_ID, stichtag: "2026-06-30" });
    expect(await screen.findByText("Kennzahlen zum 30.06.2026")).toBeTruthy();
    expect(screen.getByText("Aktuell · alle Vorgänge")).toBeTruthy();
    expect(api.anfragen("GET", pfad).some((a) => a.query.get("stichtag") === "2026-06-30")).toBe(true);
    screen.getByRole("button", { name: "Exakten Betrag und Rechenweg für Bewertung anzeigen" }).focus();
    await userEvent.setup().keyboard("{Enter}");
    const dialog = within(await screen.findByRole("dialog", { name: "Herkunft von Bewertung" }));
    expect(dialog.getByText("Exakter Betrag")).toBeTruthy();
    expect(dialog.getByText(/2\.345\.678,90/)).toBeTruthy();
  });

  it("zeigt Seite, Reiter und Herkunft auf Englisch", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    expect(await screen.findByRole("navigation", { name: "Main navigation" })).toBeTruthy();
    for (const name of ["Situation", "Value", "KPIs", "Rounds and shares", "Payments", "Files", "Master data"]) expect(verzeichnis().getByRole("link", { name: new RegExp(`^${name}`) })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Deal" })).toBeTruthy();
    expect(schmal(screen.getByRole("region", { name: "Key figures" }).textContent)).toContain("2.25x");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.getByRole("menuitem", { name: "Quarterly report (PDF, draft)" })).toBeTruthy();

    await nutzer.click(eintrag(/^Rounds and shares/));
    await nutzer.click(await screen.findByRole("tab", { name: /^Financing rounds/ }));
    expect(await screen.findByRole("region", { name: "Record and close rounds" })).toBeTruthy();
    await nutzer.click(eintrag(/^Payments/));
    await nutzer.click(await screen.findByRole("tab", { name: "Transactions" }));
    const vorgaenge = within((await screen.findAllByRole("region", { name: "Transactions" })).at(-1)!).getByRole("table");
    expect(vorgaenge.textContent).toContain("Disbursement");
    expect(vorgaenge.textContent).toContain("Reversed");
    await nutzer.click(eintrag(/^Value/));
    await nutzer.click(await screen.findByRole("tab", { name: "Valuation history" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Valuation history" })).toBeTruthy();
    expect(screen.getByRole("img", { name: /3 valuations, from €1,500,000 on 30\/09\/2024 to €2,000,000 on 30\/09\/2026/ })).toBeTruthy();

    await nutzer.click(eintrag(/^Situation/));
    await nutzer.click(await screen.findByRole("button", { name: "Show the exact amount and calculation for Valuation" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Latest valuation on 30/09/2026 (Last round)");
    expect(dialog.textContent).not.toContain("Letzte Bewertung");
    await nutzer.keyboard("{Escape}");
    await nutzer.click(screen.getByRole("button", { name: /^IRR /, description: "Show origin of IRR" }));
    const irr = await screen.findByRole("dialog");
    expect(irr.textContent).toContain("Valuation as terminal value on 30/09/2026");
    expect(irr.textContent).toContain("Disbursements (1 payments, excluding cancelled pairs)");
    expect(irr.textContent).toContain("IRR of the holding (XIRR, act/365)");
    await nutzer.keyboard("{Escape}");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const mit = new URL(screen.getByRole("menuitem", { name: "Quarterly report (PDF, draft)" }).getAttribute("href")!, "http://x");
    expect(mit.searchParams.get("language")).toBe("en");
  });

  it("Abschnitte der Akte in der Leiste, Sichten als Reiter; bei Anteilen aus Runden gibt es die Kapitaltabelle", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    rendereApp(url);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    const orte = () => {
      const kopf = verzeichnis().getAllByRole("link").filter((l) => !l.closest('[id$="verknuepft"]'));
      return kopf.map((l) => l.textContent?.replace(/\d+$/, "")).filter((n) => n && n !== "Alpha, Wachstum" && n !== "Alpha Energie");
    };
    // Mit den Abschnitten der Firma (Kontakte und Zusammenarbeit, Engagement) in der Unternehmensakte.
    expect(orte()).toEqual(["Lage", "Wert", "Kennzahlen", "Runden und Anteile", "Zahlungen", "Kontakte und Zusammenarbeit", "Engagement", "Ablage", "Chronik", "Stammdaten"]);
    // Rückweg oben in der Leiste zur Liste der Firmen; der Fonds der Position steht im Kopf.
    expect(within(screen.getByRole("complementary", { name: "Seitenleiste" })).getByRole("link", { name: /Unternehmen/ }).getAttribute("href")).toBe("/companies");
    expect(within(screen.getByRole("heading", { level: 1 }).closest("header")!).getByRole("link", { name: "Beispielfonds I" }).getAttribute("href")).toBe(`/funds/${FONDS_ID}`);
    const reiterVon = async (ort: string) => {
      await nutzer.click(eintrag(new RegExp(`^${ort}`)));
      return within(await screen.findByRole("tablist", { name: ort })).getAllByRole("tab").map((r) => r.textContent?.replace(/\s*\d+$/, ""));
    };
    expect(await reiterVon("Wert")).toEqual(["Bewertungen", "Bewertungsverlauf", "Währung"]);
    expect(await reiterVon("Runden und Anteile")).toEqual(["Finanzierungsrunden", "Captable", "Exit-Szenario", "Handelsregister"]);
    // Anteile je Runde: Seed mit 81.000 von 810.000 Anteilen beim Fonds und 40.500 bei Beta Medizin
    const balken = within(await screen.findByRole("region", { name: "Anteile je Runde" }));
    const seed = balken.getAllByRole("listitem")[0]!;
    expect(seed.textContent).toContain("Seed");
    expect(seed.textContent).toContain("Dieser Fonds 10,0 %");
    expect(seed.textContent).toContain("Neue Investoren 5,0 %, frühere Investoren 0,0 %, übrige Anteile 85,0 %.");
    expect(await reiterVon("Zahlungen")).toEqual(["Instrumente", "Transaktionen", "Zinsen des Instruments"]);
    // ESG, Zugang und Hinweise sind Reiter der Erweiterung (ee/web); im Kern hat der Abschnitt Kennzahlen keine Reiter.
    expect(await reiterVon("Ablage")).toEqual(["Dokumente der Position", "Gremien", "Dokumente der Firma", "Verknüpft"]);
    // Am Ende jedes Abschnitts führt ein Link zum nächsten
    expect(screen.getByRole("link", { name: "Weiter in der Akte: Chronik ↓" })).toBeTruthy();
    // Keine Reiter in Reitern
    expect(document.querySelectorAll(".cw-tabs--fest")).toHaveLength(1);
    await nutzer.click(eintrag("Stammdaten"));
    const marken = within(await screen.findByRole("navigation", { name: "Stammdaten" }));
    expect(marken.getAllByRole("link").map((m) => m.textContent)).toEqual(["Unternehmen", "Förderung und Buchhaltung", "Zusatzfelder Beteiligung", "Zusatzfelder Instrument"]);
  });

  it("zeigt bei einem Darlehen (keine Anteile des Fonds aus Runden) keine Kapitaltabelle; deren Adresse führt zu den Runden im Kapital", async () => {
    const ohneAnteile = { ...beteiligungDaten, runden: beteiligungDaten.runden.map((r) => ({ ...r, positionen: r.positionen.map((p) => ({ ...p, diesesFonds: false })) })) };
    spieleApi({ [`/api/v1/beteiligungen/${BET_ID}`]: { koerper: ohneAnteile } });
    rendereApp(`${url}?tab=financing&subtab=waterfall`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    expect(screen.queryByRole("tab", { name: "Captable" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Exit-Szenario" })).toBeNull();
    // Die Runden der Firma sind die erste Sicht des Abschnitts.
    expect(aktiv()).toEqual(["Finanzierungsrunden"]);
    expect(verzeichnis().getByRole("link", { name: /^Runden und Anteile/ }).getAttribute("aria-current")).toBe("page");
  });

  it("zeigt ohne Bewertung, Vorgang, Runde und Deal die Leerzustände", async () => {
    spieleApi({
      [`/api/v1/beteiligungen/${BET_ID}`]: { koerper: { ...beteiligungDaten, bewertungsverlauf: [], vorgaenge: [], runden: [], deal: null } },
    });
    rendereApp(url);
    const nutzer = userEvent.setup();
    expect(await screen.findByText("Zu dieser Beteiligung gibt es keinen Deal.")).toBeTruthy();
    await nutzer.click(eintrag(/^Runden und Anteile/));
    expect(await screen.findByText(/Noch keine Runde erfasst/)).toBeTruthy();
    await nutzer.click(eintrag(/^Zahlungen/));
    await nutzer.click(await screen.findByRole("tab", { name: "Transaktionen" }));
    expect(await screen.findByText("Bis zu diesem Stichtag gibt es keine Vorgänge.")).toBeTruthy();
    await nutzer.click(eintrag(/^Wert/));
    await nutzer.click(await screen.findByRole("tab", { name: "Bewertungsverlauf" }));
    expect(await screen.findByText("Zu diesem Stichtag gibt es noch keine Bewertung.")).toBeTruthy();
  });

  it("Leiste: Links mit aria-current, Standard Lage, nie mehrere Abschnitte gleichzeitig", async () => {
    spieleApi();
    rendereApp(url);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    expect(verzeichnis().getByRole("link", { name: "Lage" }).getAttribute("aria-current")).toBe("page");
    expect(aktiv()).toEqual(["Lage"]);
    expect(screen.queryByRole("tablist")).toBeNull();
    // Genau ein Bereich steht da
    expect(document.querySelectorAll(".app-bereich")).toHaveLength(1);
    // Runden, Vorgänge und Bewertungen gehören nicht zur Übersicht.
    expect(screen.queryByRole("region", { name: "Vorgänge" })).toBeNull();
    expect(screen.queryByRole("article", { name: /Seed/ })).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: "Bewertungen" })).toBeNull();
  });

  it("Orte und Reiter stehen in der Adresse; Zurück führt zum vorigen Bereich", async () => {
    spieleApi();
    const { router } = rendereApp(url);
    const nutzer = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    await nutzer.click(eintrag(/^Zahlungen/));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "zahlungen" }));
    await nutzer.click(eintrag(/^Runden und Anteile/));
    await nutzer.click(await screen.findByRole("tab", { name: "Exit-Szenario" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "kapitaltabelle", unter: "wasserfall" }));
    await nutzer.click(eintrag("Ablage"));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "ablage" }));
    expect((router.state.location.search as Record<string, unknown>).unter).toBeUndefined();
    router.history.back();
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "kapitaltabelle", unter: "wasserfall" }));
    await waitFor(() => expect(aktiv()).toEqual(["Exit-Szenario"]));
    // Der erste Abschnitt ist der Standard und steht nicht in der Adresse
    await nutzer.click(eintrag("Lage"));
    await waitFor(() => expect(router.state.location.search).toEqual({ fonds: FONDS_ID }));
  });

  it("nimmt alte Adressen an: ?tab=financing öffnet die Runden, subtab=cap-table die Kapitaltabelle", async () => {
    spieleApi();
    const { unmount } = rendereApp(`${url}?tab=financing`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    await waitFor(() => expect(aktiv()).toEqual(["Finanzierungsrunden"]));
    unmount();
    spieleApi();
    rendereApp(`${url}?tab=financing&subtab=cap-table`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    await waitFor(() => expect(aktiv()).toEqual(["Captable"]));
    expect(verzeichnis().getByRole("link", { name: /^Runden und Anteile/ }).getAttribute("aria-current")).toBe("page");
    for (const name of ["Anteilsübertragungen", "Anteilsklassen", "Mitarbeiterbeteiligung"]) {
      await screen.findByRole("heading", { name, level: 2 });
      expect(screen.getByRole("region", { name })).toBeTruthy();
    }
  });

  it("lädt Inhalte erst mit dem Reiter (träge)", async () => {
    const api = spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    expect(api.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}/kennzahlen`)).toHaveLength(0);
    await nutzer.click(eintrag("Kennzahlen"));
    await waitFor(() => expect(api.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}/kennzahlen`).length).toBeGreaterThan(0));
  });

  it.each([
    ["tab=financing", "Runden und Anteile", "Finanzierungsrunden"],
    ["tab=financing&subtab=instruments", "Zahlungen", "Instrumente"],
    ["tab=financing&subtab=transactions", "Zahlungen", "Transaktionen"],
    ["tab=financing&subtab=interest", "Zahlungen", "Zinsen"],
    ["tab=financing&subtab=waterfall", "Runden und Anteile", "Exit-Szenario"],
    ["tab=cap-table&subtab=shares", "Runden und Anteile", "Captable"],
    ["tab=company", "Kennzahlen", null],
    ["tab=company&subtab=boards", "Ablage", "Gremien"],
    ["tab=metrics", "Kennzahlen", null],
    ["tab=boards", "Ablage", "Gremien"],
    ["tab=documents", "Ablage", "Dokumente der Position"],
    ["tab=funding", "Stammdaten", null],
  ])("führt die alte Adresse %s zum Abschnitt %s", async (adresse, abschnitt, reiter) => {
    spieleApi();
    rendereApp(`${url}?${adresse}`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    await waitFor(() => expect(verzeichnis().getByRole("link", { name: new RegExp(`^${abschnitt}`) }).getAttribute("aria-current")).toBe("page"));
    if (reiter) expect(screen.getByRole("tab", { name: new RegExp(`^${reiter}`) }).getAttribute("aria-selected")).toBe("true");
  });

  it("fällt bei einem unbekannten Ort auf die Lage zurück", async () => {
    spieleApi();
    rendereApp(`${url}?tab=gibtesnicht`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    expect(aktiv()).toEqual(["Lage"]);
  });

  it("zeigt einen übersetzten Fehler, wenn es die Beteiligung nicht gibt", async () => {
    spieleApi({ [`/api/v1/beteiligungen/${BET_ID}`]: () => fehler(404, "investment_not_found") });
    rendereApp(url);
    expect((await screen.findByRole("alert")).textContent).toContain("Die Beteiligung wurde nicht gefunden.");
  });
});
