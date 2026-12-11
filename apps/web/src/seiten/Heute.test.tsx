import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { FONDS_ID, alsRolle, rendereApp, spieleApi } from "../test/hilfen";

/** Heute (Entscheidung 531): Quellen mit genau einer Aktion je Zeile, Zähler in der Kopfzeile, leerer Zustand mit Einstiegen. Alle Daten sind erfunden. */

afterEach(() => localStorage.removeItem("carraway.sprache"));

describe("Heute", () => {
  it("zeigt je Quelle die Zeilen mit genau einer Aktion; die Freigabe führt auf die Bewertungen des Fonds zum Stichtag", async () => {
    spieleApi();
    const { router } = rendereApp("/today");
    const nutzer = userEvent.setup();
    expect(await screen.findByRole("heading", { level: 1, name: "Heute" })).toBeTruthy();
    const wiedervorlagen = await screen.findByRole("region", { name: /Wiedervorlagen/ });
    expect(within(wiedervorlagen).getByText("Rückruf vereinbaren")).toBeTruthy();
    expect(within(wiedervorlagen).getByText("überfällig")).toBeTruthy();
    expect(within(wiedervorlagen).getAllByRole("link")).toHaveLength(1);
    const bewertungen = screen.getByRole("region", { name: /Bewertungen freigeben/ });
    expect(within(bewertungen).getByText(/3 Bewertungen/)).toBeTruthy();
    // Leere Quellen erscheinen nicht.
    expect(screen.queryByRole("region", { name: /Aufgaben/ })).toBeNull();
    await nutzer.click(within(bewertungen).getByRole("link", { name: "Zur Freigabe: Fonds I" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/valuation-round`));
    expect(router.state.location.search).toMatchObject({ stichtag: "2026-06-30", freigabe: true });
  });

  it("ohne offene Arbeit: leerer Zustand mit Einstiegen nach Rechten", async () => {
    spieleApi({ "/api/v1/today": { koerper: { count: 0, sections: [{ source: "followUps", counted: true, truncated: false, rows: [] }] } }, "/api/v1/me": alsRolle("betrachter") });
    rendereApp("/today");
    expect(await screen.findByText("Nichts offen")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Einstiege" })).toBeTruthy();
  });

  it("ist auf Englisch vollständig", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi();
    rendereApp("/today");
    expect(await screen.findByRole("heading", { level: 1, name: "Today" })).toBeTruthy();
    expect(await screen.findByRole("region", { name: /Approve valuations/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Today: 2 open for me, 1 of them overdue" }).getAttribute("href")).toBe("/today");
  });
});
