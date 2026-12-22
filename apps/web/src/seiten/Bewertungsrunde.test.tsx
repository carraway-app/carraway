import { portfolioAnApi } from "@carraway/api/portfolio-vertrag";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { alsRolle, bewertungZeile, FONDS_ID, fondsDaten, ICH_ID, RUNDE_ID, rendereApp, rundenListeDaten, spieleApi } from "../test/hilfen";

const URL = `/funds/${FONDS_ID}/valuation-round?stichtag=2026-12-31`;
const API = `/api/v1/funds/${FONDS_ID}/valuation-workspace`;
const RUNDE = `/api/v1/funds/${FONDS_ID}/valuation-rounds`;
const basis = {
  aktiv: true, erstinvestment: "2025-01-01", abfrage: null, freigegeben: null, entwurf: null,
  meldelaufId: null, memoOffen: false, letzteRunde: null, referenzStichtag: null, ersteBewertung: false, fortschreiben: true,
};
const erster = { ...basis, beteiligungId: "b1", organisationId: "o1", organisation: "Unternehmen Eins" };
const zweiter = { ...basis, beteiligungId: "b2", organisationId: "o2", organisation: "Unternehmen Zwei" };
const daten = (zeilen: unknown[]) => ({ koerper: portfolioAnApi({ zeilen, waehrung: "EUR", runden: rundenListeDaten.daten, pruefung: null, pruefRundeId: null }) });

describe("Bewertungsarbeitsraum", () => {
  it("listet jede Beteiligung mit Kennzahlenstand und dem nächsten Schritt", async () => {
    spieleApi({ [API]: daten([{ ...erster, abfrage: { id: "a1", status: "eingereicht" } }, zweiter]) });
    rendereApp(URL);
    const tabelle = within(await screen.findByRole("region", { name: "Bewertungen zum Stichtag" }));
    const zeile = within(await tabelle.findByRole("row", { name: /Unternehmen Eins/ }));
    expect(zeile.getByText("Eingereicht")).toBeTruthy();
    expect(zeile.getByRole("button", { name: "Prüfen" })).toBeTruthy();
    await userEvent.click(await zeile.findByRole("button", { name: "Weitere Aktionen" }));
    expect(await screen.findByRole("menuitem", { name: "Bewerten" })).toBeTruthy();
    expect(tabelle.getByRole("row", { name: /Unternehmen Zwei/ })).toBeTruthy();
  });

  it("schreibt ausschließlich ausgewählte Beteiligungen fort", async () => {
    const api = spieleApi({
      [API]: daten([erster, zweiter]),
      [`POST ${RUNDE}`]: { status: 201, koerper: portfolioAnApi({ runde: null, bewertungen: [], uebersprungen: [] }) },
    });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("checkbox", { name: "Auswahl zur Fortschreibung: Unternehmen Eins" }));
    await nutzer.click(screen.getByRole("button", { name: "Auswahl fortschreiben (1)" }));
    await waitFor(() => expect(api.anfragen("POST", RUNDE)[0]?.koerper).toMatchObject({ investmentIds: ["b1"] }));
  });

  it("filtert zur Freigabe auf fremde, freigabebereite Entwürfe", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-12-31", "150.00", "entwurf"), freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1, bewertungsrundeId: RUNDE_ID };
    spieleApi({ [API]: daten([
      { ...erster, entwurf },
      { ...zweiter, entwurf: { ...entwurf, id: "rw2", erstelltVon: ICH_ID } },
    ]) });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Zur Freigabe bei mir" }));
    expect(await screen.findByRole("row", { name: /Unternehmen Eins/ })).toBeTruthy();
    expect(screen.queryByRole("row", { name: /Unternehmen Zwei/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Prüfen" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Freigeben" })).toBeNull();
  });

  it("bietet zu einer erledigten Bewertung keinen nächsten Schritt, nur das Zeilenmenü mit beiden Korrekturwegen", async () => {
    spieleApi({ [API]: daten([{ ...erster, freigegeben: bewertungZeile("rw9", "2026-12-31", "90.00", "freigegeben") }]) });
    rendereApp(URL);
    const zeile = await screen.findByRole("row", { name: /Unternehmen Eins/ });
    expect(within(zeile).queryByRole("button", { name: /Korrigieren|Bewerten/ })).toBeNull();
    await userEvent.setup().click(within(zeile).getByRole("button", { name: /Aktionen/ }));
    expect(screen.getByRole("menuitem", { name: "Korrigieren mit Bogen" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Korrigieren mit freiem Wert" })).toBeTruthy();
  });

  it("zeigt einen wartenden Entwurf einer ausgeschiedenen Beteiligung mit Freigabe", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-12-31", "150.00", "entwurf"), freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1, bewertungsrundeId: RUNDE_ID };
    spieleApi({ [API]: daten([{ ...erster, aktiv: false, entwurf }]) });
    rendereApp(`${URL}&freigabe=true`);
    expect(await screen.findByRole("row", { name: /Unternehmen Eins/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Prüfen" })).toBeTruthy();
  });

  it("gibt nur aus der Ansicht frei und führt mit „Freigeben und weiter“ zum nächsten Eintrag", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-12-31", "150.00", "entwurf"), freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1, bewertungsrundeId: RUNDE_ID, begruendung: null, grundlage: null };
    const liste = (b: string, id: string) => ({ [`/api/v1/beteiligungen/${b}/bewertungen`]: { koerper: { daten: [{ ...entwurf, id, beteiligungId: b, vorwert: { wert: "100.00", methode: "anschaffungskosten", stichtag: "2026-09-30" } }] } } });
    const api = spieleApi({
      [API]: daten([{ ...erster, entwurf }, { ...zweiter, entwurf: { ...entwurf, id: "rw2" } }]),
      ...liste("b1", "rw1"), ...liste("b2", "rw2"),
      "POST /api/v1/bewertungen/rw1/freigeben": { koerper: { ...entwurf, status: "freigegeben" } },
    });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click((await screen.findAllByRole("button", { name: "Prüfen" }))[0]!);
    const ansicht = within(await screen.findByRole("dialog", { name: "Unternehmen Eins prüfen" }));
    expect(await ansicht.findByText("Keine Begründung angegeben.")).toBeTruthy();
    expect(ansicht.getByText("Geltender Wert, 30.09.2026")).toBeTruthy();
    expect(ansicht.getByText("+50 %")).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/bewertungen/rw1/freigeben")).toHaveLength(0);
    await nutzer.click(ansicht.getByRole("button", { name: "Freigeben und weiter" }));
    expect(await screen.findByRole("dialog", { name: "Unternehmen Zwei prüfen" })).toBeTruthy();
    expect(screen.getByText("Unternehmen Eins: Freigabe erteilt.")).toBeTruthy();
  });

  it("unterscheidet offene Memos und den Stand der Freigaben", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-12-31", "150.00", "entwurf"), entwurfUrheber: [], freigaben: [{ von: "p1", am: "2026-12-31T12:00:00Z" }], bewertungsfreigaben: 2 };
    spieleApi({ [API]: daten([{ ...erster, entwurf, memoOffen: true }, { ...zweiter, entwurf: { ...entwurf, id: "rw2" } }]) });
    rendereApp(URL);
    expect(await within(await screen.findByRole("row", { name: /Unternehmen Eins/ })).findByText("Wartet auf Memo")).toBeTruthy();
    expect(within(await screen.findByRole("row", { name: /Unternehmen Zwei/ })).getByText(/1 von 2/)).toBeTruthy();
  });

  it("führt insolvente oder abgeschriebene Beteiligungen ohne offenen Schritt", async () => {
    spieleApi({ [API]: daten([{ ...erster, aktiv: false }]) });
    rendereApp(URL);
    const zeile = within(await screen.findByRole("row", { name: /Unternehmen Eins/ }));
    expect(zeile.getByText("Nicht aktiv")).toBeTruthy();
    expect(zeile.queryByText("Bewertung offen")).toBeNull();
  });

  it("verlinkt von der Fondsnavigation auf den Stichtag mit offenen Freigaben", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-12-31", "150.00", "entwurf"), freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1 };
    spieleApi({
      [RUNDE]: { koerper: portfolioAnApi({ ...rundenListeDaten, pendingValuations: [{ asOfDate: "2026-12-31" }] }) },
      [API]: daten([{ ...erster, entwurf }, zweiter]),
    });
    rendereApp(`/funds/${FONDS_ID}`);
    const hinweis = await screen.findByRole("link", { name: /Bewertungen.*1/ });
    expect(hinweis.getAttribute("href")).toContain("asOf=2026-12-31");
    await userEvent.click(hinweis);
    expect(await screen.findByRole("row", { name: /Unternehmen Eins/ })).toBeTruthy();
    expect(screen.queryByRole("row", { name: /Unternehmen Zwei/ })).toBeNull();
  });

  it("zeigt Betrachtern den Stand ohne Erfassungsaktionen", async () => {
    spieleApi({ "/api/v1/me": alsRolle("betrachter"), [API]: daten([erster]) });
    rendereApp(URL);
    expect(await screen.findByRole("row", { name: /Unternehmen Eins/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bewerten" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("Quartalsablauf außerhalb des Arbeitsraums", () => {
  it("zeigt an der Beteiligung das Quartalsband mit Stufen und genau einem nächsten Schritt", async () => {
    spieleApi({ [API]: daten([{ ...erster, abfrage: { id: "a1", status: "bestaetigt" } }]) });
    rendereApp("/investments/b1?asOf=2026-12-31");
    const band = within(await screen.findByRole("region", { name: "Quartal Q4 2026" }));
    const liste = band.getByRole("list", { name: "Stand im Quartal" });
    // Alle Stufen sind sichtbar, die Liste braucht keinen zusätzlichen Tabstopp.
    expect(liste.hasAttribute("tabindex")).toBe(false);
    const stufen = within(liste).getAllByRole("listitem");
    expect(stufen.map((s) => s.textContent)).toEqual(["✓Werte vorhanden", "✓Werte bestätigt", "3Bewertet", "4Freigegeben", "5Im Meldelauf"]);
    expect(stufen[2]!.getAttribute("aria-current")).toBe("step");
    expect(band.getByText("Quartalswerte bestätigt · Als Nächstes „Bewerten“ (Bearbeiter).")).toBeTruthy();
    expect(band.getAllByRole("button")).toHaveLength(1);
    expect(band.getByRole("button", { name: "Bewerten" })).toBeTruthy();
    expect(band.getByRole("link", { name: "In den Bewertungen zum Stichtag öffnen" }).getAttribute("href")).toContain("/valuation-round");
  });

  it("nennt im Quartalsband die Frist der aktuellen Stufe aus den Stammdaten des Fonds (Rückmeldung aus dem Bewertungstest)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-22T10:00:00"));
    try {
      spieleApi({ [API]: daten([{ ...erster, abfrage: { id: "a1", status: "bestaetigt" } }]), [`/api/v1/fonds/${FONDS_ID}`]: { koerper: { ...fondsDaten.daten[0], quartalsfristen: { datenTage: 15, bewertungTage: 20 } } } });
      rendereApp("/investments/b1?asOf=2026-12-31");
      const band = within(await screen.findByRole("region", { name: "Quartal Q4 2026" }));
      // Aktuelle Stufe ist „Bewertet“: Frist Bewertung am 20.01.2027, zwei Tage überfällig.
      expect(await band.findByText("Frist 20.01.2027, seit 2 Tagen überfällig")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("zeigt ohne eigenen Schritt den Stand", async () => {
    spieleApi({ "/api/v1/me": alsRolle("betrachter"), [API]: daten([{ ...erster, abfrage: { id: "a1", status: "eingereicht" } }]) });
    rendereApp("/investments/b1?asOf=2026-12-31");
    const band = within(await screen.findByRole("region", { name: "Quartal Q4 2026" }));
    expect(band.queryByRole("button")).toBeNull();
    expect(band.getByText("Quartalswerte eingereicht · Für Sie ist nichts offen.")).toBeTruthy();
  });

  it.each([
    { lauf: null, text: "Bewertung freigegeben · Meldelauf noch offen" },
    { lauf: "m1", text: "Bewertung freigegeben · Im freigegebenen Meldelauf enthalten" },
  ])("unterscheidet Bewertungsfreigabe und Meldelauf ($lauf)", async ({ lauf, text }) => {
    const freigegeben = bewertungZeile("rw1", "2026-12-31", "150.00", "freigegeben");
    spieleApi({ [API]: daten([{ ...erster, freigegeben, meldelaufId: lauf }]) });
    rendereApp("/investments/b1?asOf=2026-12-31");
    const band = within(await screen.findByRole("region", { name: "Quartal Q4 2026" }));
    expect(band.getByText(`${text} · Für Sie ist nichts offen.`)).toBeTruthy();
    expect(band.queryByRole("button")).toBeNull();
  });

  it("beschreibt bei fehlendem Recht nur den Stand der Bewertung", async () => {
    const freigegeben = bewertungZeile("rw1", "2026-12-31", "150.00", "freigegeben");
    spieleApi({ "/api/v1/me": alsRolle("betrachter", { bereiche: ["portfolio"] }), [API]: daten([{ ...erster, freigegeben }]) });
    rendereApp("/investments/b1?asOf=2026-12-31");
    const band = within(await screen.findByRole("region", { name: "Quartal Q4 2026" }));
    expect(band.getByText("Bewertung freigegeben · Für Sie ist nichts offen.")).toBeTruthy();
    expect(band.queryByText(/Meldelauf/)).toBeNull();
  });

  it("filtert auf bei mir offene Quartalsschritte", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-09-30", "150.00", "entwurf"), erstelltVon: ICH_ID };
    spieleApi({ "/api/v1/me": alsRolle("freigeber"), [API]: daten([{ ...erster, entwurf }, zweiter]) });
    rendereApp(`/funds/${FONDS_ID}`);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Bei mir offen (1)" }));
    expect(await screen.findByRole("link", { name: "Beta Medizin" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Alpha Energie" })).toBeNull();
  });

  it("führt im Portfolio je Beteiligung genau einen nächsten Schritt", async () => {
    spieleApi({ [API]: daten([{ ...erster, abfrage: { id: "a1", status: "eingereicht" } }, { ...zweiter, beteiligungId: "b2" }]) });
    rendereApp(`/funds/${FONDS_ID}`);
    const tabelle = (await screen.findAllByRole("table"))[0]!;
    expect(await within(tabelle).findByRole("columnheader", { name: "Nächster Schritt" })).toBeTruthy();
    const erste = within(within(tabelle).getByRole("row", { name: /Alpha Energie/ }));
    expect(erste.getAllByRole("button")).toHaveLength(1);
    expect(erste.getByRole("button", { name: "Prüfen" })).toBeTruthy();
  });

  it("führt im Portfolio zum Freigeben in den Arbeitsraum und zeigt nach der Freigabe nur den Stand", async () => {
    const entwurf = { ...bewertungZeile("rw1", "2026-09-30", "150.00", "entwurf"), freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1 };
    spieleApi({ [API]: daten([{ ...erster, entwurf }, { ...zweiter, beteiligungId: "b2", freigegeben: bewertungZeile("rw2", "2026-09-30", "90.00", "freigegeben") }]) });
    rendereApp(`/funds/${FONDS_ID}?asOf=2026-11-15`);
    const tabelle = (await screen.findAllByRole("table"))[0]!;
    const link = await within(tabelle).findByRole("link", { name: "Prüfen" });
    expect(link.getAttribute("href")).toContain("/valuation-round");
    expect(link.getAttribute("href")).toContain("2026-09-30");
    expect(within(within(tabelle).getByRole("row", { name: /Beta/ })).queryByRole("button")).toBeNull();
  });
});
