import { portfolioAnApi } from "@carraway/api/portfolio-vertrag";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { merkeFonds } from "../zustand";
import { alsRolle, bewertungZeile, FONDS_ID, ICH_ID, rendereApp, spieleApi } from "../test/hilfen";

/** Quartal (Entscheidung 533): Stufen in Summe und je Fonds, Links mit Stichtag und Status auf die Listen, Wechsel des Quartals. Alle Daten sind erfunden. */

afterEach(() => localStorage.removeItem("carraway.sprache"));

const WORKSPACE = `/api/v1/funds/${FONDS_ID}/valuation-workspace`;
const basis = {
  aktiv: true, erstinvestment: "2025-01-01", abfrage: null, freigegeben: null, entwurf: null,
  meldelaufId: null, memoOffen: false, letzteRunde: null, referenzStichtag: null, ersteBewertung: false, fortschreiben: false,
};
const unternehmen = (nr: string, extra: object = {}) => ({ ...basis, beteiligungId: `b${nr}`, organisationId: `o${nr}`, organisation: `Unternehmen ${nr}`, ...extra });
const entwurf = { ...bewertungZeile("rw1", "2026-06-30", "150.00", "entwurf"), erfasstAm: "2026-07-01T10:00:00Z", freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1 };
const arbeitsraum = (zeilen: unknown[]) => ({ koerper: portfolioAnApi({ zeilen, waehrung: "EUR", runden: [], pruefung: null, pruefRundeId: null }) });
const feld = () => screen.findByRole("table", { name: "Stand je Unternehmen und Stufe zum 30.06.2026" });

afterEach(() => vi.useRealTimers());

describe("Quartal je Unternehmen", () => {
  const zeilen = [
    unternehmen("A", { entwurf }),
    unternehmen("B", { entwurf: { ...entwurf, id: "rw2", erstelltVon: ICH_ID } }),
    unternehmen("C", { freigegeben: { ...entwurf, id: "rw3", status: "freigegeben" }, meldelaufId: "m1" }),
  ];

  it("zeigt je Unternehmen den Stand, den eigenen Schritt als Knopf und das Warten auf andere", async () => {
    const api = spieleApi({ [WORKSPACE]: arbeitsraum(zeilen), "POST /api/v1/valuations/rw1/approve": { koerper: {} },
      "/api/v1/investments/bA/valuations": { koerper: portfolioAnApi({ daten: [{ ...entwurf, beteiligungId: "bA" }] }) } });
    rendereApp("/quarter?asOf=2026-06-30");
    const tabelle = within(await feld());
    const eins = within(tabelle.getByRole("row", { name: /Unternehmen A/ }));
    expect(eins.getAllByText("Erledigt")).toHaveLength(3);
    const zwei = within(tabelle.getByRole("row", { name: /Unternehmen B/ }));
    expect(zwei.getByText(/^Wartet auf Freigabe seit/)).toBeTruthy();
    expect(zwei.queryByRole("button")).toBeNull();
    expect(screen.getByText("Schritt bei Ihnen").parentElement!.textContent).toContain("1");
    // „Nächsten Schritt öffnen“ zeigt die Freigabeansicht; freigegeben wird erst darin.
    await userEvent.click(screen.getByRole("button", { name: "Nächsten Schritt öffnen" }));
    const erstes = await screen.findByRole("dialog", { name: "Unternehmen A prüfen" });
    expect(api.anfragen("POST", "/api/v1/valuations/rw1/approve")).toHaveLength(0);
    await userEvent.click(within(erstes).getByRole("button", { name: "Schließen" }));
    // Der Knopf im Feld öffnet dieselbe Ansicht.
    await userEvent.click(eins.getByRole("button", { name: "Prüfen: Unternehmen A" }));
    await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Freigeben" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/valuations/rw1/approve")).toHaveLength(1));
    // Nach dem Schritt laden auch die Summen über alle Fonds neu.
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/quarter").length).toBeGreaterThan(1));
  });

  it("filtert „Bei mir“ und „Offen“ über die Adresse", async () => {
    spieleApi({ [WORKSPACE]: arbeitsraum(zeilen) });
    const { router } = rendereApp("/quarter?asOf=2026-06-30&view=mine");
    const tabelle = within(await feld());
    expect(tabelle.getByRole("row", { name: /Unternehmen A/ })).toBeTruthy();
    expect(tabelle.queryByRole("row", { name: /Unternehmen B/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Offen" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ ansicht: "offen", stichtag: "2026-06-30" }));
    expect(within(await feld()).getByRole("row", { name: /Unternehmen B/ })).toBeTruthy();
    expect(within(await feld()).queryByRole("row", { name: /Unternehmen C/ })).toBeNull();
  });
});

describe("Quartal", () => {
  it("zeigt die Stufen in Summe mit Links auf die gefilterte Liste und je Fonds mit Links auf die Seite des Fonds", async () => {
    const api = spieleApi();
    rendereApp("/quarter?asOf=2026-06-30");
    expect(await screen.findByRole("heading", { level: 1, name: "Quartal" })).toBeTruthy();
    const summe = within(await screen.findByRole("region", { name: "Alle Fonds" }));
    // Abfragen: beantwortet = eingereicht + bestätigt (7 von 10), offen 3.
    expect(summe.getByRole("progressbar", { name: "7 von 10 erledigt" })).toBeTruthy();
    const offen = summe.getByRole("link", { name: "Abfragen beantwortet: 3 offen ansehen" });
    expect(offen.getAttribute("href")).toContain("/metric-requests?");
    expect(offen.getAttribute("href")).toContain("asOf=2026-06-30");
    expect(summe.getByRole("link", { name: "Werte bestätigt: 2 offen ansehen" })).toBeTruthy();
    expect(summe.getByRole("link", { name: "Bewertungen freigegeben: 4 offen ansehen" }).getAttribute("href")).toContain("/valuations?");
    // Stufen ohne Bereich erscheinen nicht.
    expect(summe.queryByText("Berichte freigegeben")).toBeNull();
    const tabelle = within(screen.getByRole("table", { name: "Stand je Fonds und Stufe (erledigt von gesamt)" }));
    const zelle = tabelle.getByRole("link", { name: "6/10: Bewertungen freigegeben, Beispielfonds I" });
    expect(zelle.getAttribute("href")).toBe(`/funds/${FONDS_ID}/valuation-round?asOf=2026-06-30`);
    // Auch Kennzahlen übernehmen den Stichtag als Filter (Issue #647).
    expect(tabelle.getByRole("link", { name: "7/10: Abfragen beantwortet, Beispielfonds I" }).getAttribute("href")).toBe(`/funds/${FONDS_ID}/metrics?asOf=2026-06-30`);
    expect(tabelle.getAllByLabelText("Kein Zugriff auf diesen Bereich")).toHaveLength(2);
    expect(api.anfragen("GET", "/api/v1/quarter")[0]!.query.get("asOf")).toBe("2026-06-30");
  });

  it("Sammelfreigabe zeigt erst die Liste, gibt genau die gezeigten frei und meldet Übersprungene (Vier-Augen)", async () => {
    const zeile = (id: string, organization: string, ownDraft: boolean) => ({ id, fundId: FONDS_ID, fundName: "Beispielfonds I", currency: "EUR", investmentId: `b-${id}`, organizationId: `o-${id}`, organization,
      value: "150.00", previousValue: "100.00", previousAsOf: "2026-03-31", method: "multiple", justification: "Vergleichswerte", policyVersion: null, ownDraft, revision: `r-${id}` });
    const api = spieleApi({
      "/api/v1/quarter/pending-valuations": { koerper: { valuations: [zeile("v1", "Unternehmen Eins", false), zeile("v2", "Unternehmen Zwei", true)] } },
      "POST /api/v1/quarter/approve-valuations": { koerper: { results: [{ id: "v1", fundId: FONDS_ID, result: "done", code: null }], done: 1, partial: 0, skipped: 0 } },
    });
    rendereApp("/quarter?asOf=2026-06-30");
    await userEvent.click(await screen.findByRole("button", { name: "Sammelfreigabe" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sammelfreigabe" }));
    const eins = within(await dialog.findByRole("row", { name: /Unternehmen Eins/ }));
    expect(eins.getByText(/100,00/)).toBeTruthy();
    expect(eins.getByText(/150,00/)).toBeTruthy();
    expect(eins.getByText(/\+50,00/)).toBeTruthy();
    expect(eins.getByText("Multiplikator")).toBeTruthy();
    expect(within(dialog.getByRole("row", { name: /Unternehmen Zwei/ })).getByText("Von Ihnen erfasst, wird übersprungen")).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/quarter/approve-valuations")).toHaveLength(0);
    await userEvent.click(dialog.getByRole("button", { name: "1 Bewertung freigeben" }));
    expect(await screen.findByText(/1 erledigt/)).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/quarter/approve-valuations")[0]!.koerper).toEqual({ asOf: "2026-06-30", valuations: [{ id: "v1", revision: "r-v1" }] });
    // Werte bestätigen hat einen eigenen Knopf; Betrachter sehen keine Sammelaktionen (siehe nächster Test).
    expect(screen.getByRole("button", { name: "Alle eingereichten bestätigen" })).toBeTruthy();
  });

  it("ohne Freigabe- oder Bearbeiterrecht keine Sammelaktionen", async () => {
    spieleApi({ "/api/v1/me": alsRolle("betrachter") });
    rendereApp("/quarter?asOf=2026-06-30");
    await screen.findByRole("region", { name: "Alle Fonds" });
    expect(screen.queryByRole("button", { name: "Sammelfreigabe" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Alle eingereichten bestätigen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Abfragen planen" })).toBeNull();
  });

  it("Abfragen planen und Meldeläufe starten: eine Eingabe, Ergebnis mit Gründen der Übersprungenen (Issue #648)", async () => {
    const stufen = { requests: { open: 1, submitted: 0, confirmed: 0, revoked: 0 }, filings: { draft: 0, reviewed: 0, approved: 0 } };
    const api = spieleApi({
      "/api/v1/quarter": { koerper: { asOf: "2026-06-30", funds: [{ fundId: FONDS_ID, fundName: "Beispielfonds I", shortName: null, stages: stufen, deadlines: [] }], total: stufen } },
      "POST /api/v1/quarter/plan-requests": {
        koerper: { results: [{ id: "b1", fundId: FONDS_ID, result: "done", code: null }, { id: "b2", fundId: FONDS_ID, result: "skipped", code: "metric_request_recipient_missing" }], done: 1, partial: 0, skipped: 1 },
      },
      "POST /api/v1/quarter/start-filings": {
        koerper: { results: [{ id: "bewertungstabelle", fundId: FONDS_ID, result: "skipped", code: "reporting_run_exists" }], done: 0, partial: 0, skipped: 1 },
      },
    });
    rendereApp("/quarter?asOf=2026-06-30");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Abfragen planen" }));
    const faellig = screen.getByLabelText("Fällig am") as HTMLInputElement;
    await nutzer.clear(faellig);
    await nutzer.type(faellig, "2099-07-31");
    await nutzer.click(screen.getByRole("button", { name: "Abfragen anlegen" }));
    expect(await screen.findByText("1 × Für die Beteiligung ist keine Kontaktperson mit gültiger Mailadresse hinterlegt.")).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/quarter/plan-requests")[0]!.koerper).toEqual({ asOf: "2026-06-30", dueOn: "2099-07-31", language: "de" });
    await nutzer.click(screen.getByRole("button", { name: "Meldeläufe anlegen" }));
    expect(await screen.findByText("1 × Für Fonds, Definition und Zeitraum gibt es schon einen Meldelauf.")).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/quarter/start-filings")[0]!.koerper).toEqual({ asOf: "2026-06-30", language: "de" });
  });

  it("zeigt je Fonds die nächste offene Frist; überfällig hervorgehoben (Rückmeldung aus dem Bewertungstest)", async () => {
    const fonds = (deadlines: object[]) => ({ asOf: "2026-06-30", funds: [{ fundId: FONDS_ID, fundName: "Beispielfonds I", shortName: null, stages: { valuations: { draft: 1, approved: 0 } }, deadlines }], total: { valuations: { draft: 1, approved: 0 } } });
    spieleApi({ "/api/v1/quarter": { koerper: fonds([
      { step: "data", dueOn: "2026-07-15", daysLeft: -4, done: true },
      { step: "valuation", dueOn: "2026-07-20", daysLeft: -1, done: false },
      { step: "approval", dueOn: "2026-07-25", daysLeft: 4, done: false },
    ]) } });
    rendereApp("/quarter?asOf=2026-06-30");
    const tabelle = within(await screen.findByRole("table", { name: "Stand je Fonds und Stufe (erledigt von gesamt)" }));
    expect(tabelle.getByRole("columnheader", { name: "Nächste Frist" })).toBeTruthy();
    const zelle = tabelle.getByText(/Frist Bewertung/).closest("span")!;
    expect(zelle.textContent).toBe("Frist Bewertung · 20.07.2026 · seit 1 Tag überfällig");
    expect(screen.getByText(/Fristen stellen Sie in den Stammdaten des Fonds ein/)).toBeTruthy();
  });

  it("ohne Fristen: „Keine Frist“ in der Spalte", async () => {
    spieleApi();
    rendereApp("/quarter?asOf=2026-06-30");
    const tabelle = within(await screen.findByRole("table", { name: "Stand je Fonds und Stufe (erledigt von gesamt)" }));
    expect(tabelle.getByText("Keine Frist")).toBeTruthy();
  });

  it("wechselt das Quartal über die Adresse", async () => {
    // Die Schnellwahl folgt der Uhr: festes Datum.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T10:00:00"));
    const api = spieleApi();
    const { router } = rendereApp("/quarter?asOf=2026-06-30");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Stichtag: 30.06.2026" }));
    await nutzer.click(await screen.findByRole("button", { name: "Q1 2026" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ stichtag: "2026-03-31" }));
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/quarter").some((a) => a.query.get("asOf") === "2026-03-31")).toBe(true));
  });

  it("die Liste über alle Fonds übernimmt den Stichtag als Filter, zeigt ihn an und lässt ihn entfernen", async () => {
    const api = spieleApi();
    const { router } = rendereApp("/metric-requests?asOf=2026-06-30&status=open");
    expect(await screen.findByText("Stichtag 30.06.2026")).toBeTruthy();
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/metrics/metric-requests")[0]!.query.get("stichtag")).toBe("2026-06-30"));
    await userEvent.click(screen.getByRole("button", { name: "Stichtag entfernen" }));
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty("stichtag"));
  });

  for (const sprache of ["de", "en"] as const) {
    it(`ist ohne axe-Verstöße (${sprache})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      spieleApi();
      rendereApp("/quarter?asOf=2026-06-30");
      expect(await screen.findByRole("heading", { level: 1, name: sprache === "de" ? "Quartal" : "Quarter" })).toBeTruthy();
      const tabelle = within(await screen.findByRole("table"));
      const stufe = sprache === "de" ? "Bewertungen freigegeben" : "Valuations approved";
      const fortschritt = tabelle.getByRole("link", { name: `6/10: ${stufe}, Beispielfonds I` });
      expect(fortschritt.textContent).toBe("6/10");
      const regeln = ["aria-allowed-attr", "aria-valid-attr-value", "duplicate-id-aria", "button-name", "link-name", "label-content-name-mismatch", "list", "listitem", "heading-order", "nested-interactive"];
      const ergebnis = await axe.run(document.body, { runOnly: { type: "rule", values: regeln }, resultTypes: ["violations"] });
      expect(ergebnis.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
});

describe("Quartal: Vorgaben", () => {
  const ZWEI = "00000000-0000-4000-8000-0000000000f2";
  const fonds = (fundId: string, fundName: string, companies: number) => ({
    fundId, fundName, shortName: null, companies, deadlines: [], stages: { valuations: { draft: 0, approved: 0 } },
  });
  const antwort = { "/api/v1/quarter": { koerper: { asOf: "2026-06-30", funds: [fonds(ZWEI, "Leerer Fonds", 0), fonds(FONDS_ID, "Beispielfonds I", 3)], total: {} } } };
  const wahl = async () => (await screen.findByRole("combobox", { name: "Fonds" })) as HTMLSelectElement;

  it("öffnet ohne Wahl den ersten Fonds mit Unternehmen", async () => {
    localStorage.clear();
    sessionStorage.clear();
    spieleApi(antwort);
    rendereApp("/quarter?asOf=2026-06-30");
    expect((await wahl()).value).toBe(FONDS_ID);
  });

  it.each([
    ["der zuletzt gewählte Fonds geht vor", "/quarter?asOf=2026-06-30"],
    ["die Wahl in der Adresse gilt immer", `/quarter?asOf=2026-06-30&fund=${ZWEI}`],
  ])("%s", async (_fall, adresse) => {
    merkeFonds(ZWEI);
    spieleApi(antwort);
    rendereApp(adresse);
    expect((await wahl()).value).toBe(ZWEI);
  });

  it("bietet in der Schnellwahl das laufende Quartal gekennzeichnet an, vorgegeben bleibt das abgeschlossene", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T10:00:00"));
    const api = spieleApi();
    const { router } = rendereApp("/quarter");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^Stichtag:/ }));
    expect(api.anfragen("GET", "/api/v1/quarter")[0]!.query.get("asOf")).toBe("2026-09-30");
    await nutzer.click(await screen.findByRole("button", { name: "Q4 2026 (laufend)" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ stichtag: "2026-12-31" }));
  });
});
