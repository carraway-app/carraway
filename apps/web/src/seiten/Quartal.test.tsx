import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { alsRolle, FONDS_ID, rendereApp, spieleApi } from "../test/hilfen";
import { verschiebeQuartal } from "./Quartal";

/** Quartal (Entscheidung 533): Stufen in Summe und je Fonds, Links mit Stichtag und Status auf die Listen, Wechsel des Quartals. Alle Daten sind erfunden. */

afterEach(() => localStorage.removeItem("carraway.sprache"));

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

  it("Sammelfreigabe: der Server gibt je Bewertung frei und meldet Übersprungene (Vier-Augen)", async () => {
    const api = spieleApi({
      "POST /api/v1/quarter/approve-valuations": {
        koerper: { results: [{ id: "v1", fundId: FONDS_ID, result: "done", code: null }, { id: "v2", fundId: FONDS_ID, result: "skipped", code: "four_eyes_violated" }], done: 1, partial: 0, skipped: 1 },
      },
    });
    rendereApp("/quarter?asOf=2026-06-30");
    await userEvent.click(await screen.findByRole("button", { name: "Sammelfreigabe" }));
    expect(await screen.findByText(/1 erledigt, 1 übersprungen\. Eigene oder von Ihnen bearbeitete Entwürfe/)).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/quarter/approve-valuations")[0]!.koerper).toEqual({ asOf: "2026-06-30" });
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
    await nutzer.click(screen.getByRole("button", { name: "Meldeläufe starten" }));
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
    const api = spieleApi();
    const { router } = rendereApp("/quarter?asOf=2026-06-30");
    await userEvent.click(await screen.findByRole("link", { name: "Vorheriges Quartal" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ stichtag: "2026-03-31" }));
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/quarter").some((a) => a.query.get("asOf") === "2026-03-31")).toBe(true));
    expect(verschiebeQuartal("2026-12-31", 1)).toBe("2027-03-31");
    expect(verschiebeQuartal("2026-03-31", -1)).toBe("2025-12-31");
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
