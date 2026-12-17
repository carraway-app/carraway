import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { DEAL_ID, FONDS_ID, alsRolle, rendereApp, spieleApi } from "../test/hilfen";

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

  it("öffnet die Aufgaben eines Deals und hebt die ausgewählte Zeile hervor", async () => {
    const id = "00000000-0000-4000-8000-000000000077";
    const aufgabe = { id, titel: "Unterlagen anfordern", notiz: null, faellig: null, erledigtAm: null, zustaendigId: null, zustaendigName: null, organisation: null, person: null, deal: { id: DEAL_ID, titel: "Alpha, Wachstum" } };
    spieleApi({
      "/api/v1/today": { koerper: { count: 1, sections: [{ source: "tasks", counted: true, truncated: false, rows: [
        { id, title: aufgabe.titel, path: `/deals/${DEAL_ID}?tab=tasks&highlight=${id}` },
      ] }] } },
      "/api/v1/crm/tasks": { koerper: { daten: [{ ...aufgabe, id: "andere-aufgabe", titel: "Rückruf vereinbaren" }, aufgabe] } },
    });
    rendereApp("/today");
    await userEvent.setup().click(await screen.findByRole("link", { name: "Öffnen: Unterlagen anfordern" }));
    const aufgaben = await screen.findByRole("region", { name: "Aufgaben" });
    const zielzeile = (await within(aufgaben).findByText(aufgabe.titel)).closest("li");
    expect(zielzeile?.getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(zielzeile);
    expect(within(aufgaben).getByText("Rückruf vereinbaren").closest("li")?.hasAttribute("aria-current")).toBe(false);
  });

  it("Fristen im Quartal: Schritt, Fälligkeit in Tagen und Link auf das Quartal (Rückmeldung aus dem Bewertungstest)", async () => {
    const frist = (step: string, count: number, overdue: boolean) => ({ id: `frist-${step}`, title: "Fonds I", detail: step, date: "2026-10-15", overdue, fundId: FONDS_ID, fundName: "Fonds I", count, path: "/quarter?asOf=2026-09-30" });
    spieleApi({ "/api/v1/today": { koerper: { count: 2, sections: [{ source: "deadlines", counted: true, truncated: false, rows: [frist("data", -2, true), frist("valuation", 3, false)] }] } } });
    const { router } = rendereApp("/today");
    const fristen = await screen.findByRole("region", { name: /Fristen im Quartal/ });
    expect(within(fristen).getByText("Frist Daten · seit 2 Tagen überfällig")).toBeTruthy();
    expect(within(fristen).getByText("Frist Bewertung · fällig in 3 Tagen")).toBeTruthy();
    expect(within(fristen).getAllByText("überfällig")).toHaveLength(1);
    await userEvent.setup().click(within(fristen).getAllByRole("link", { name: "Zum Quartal: Fonds I" })[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe("/quarter"));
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
