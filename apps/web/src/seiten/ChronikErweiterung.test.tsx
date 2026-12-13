import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { meldeErweiterungAn } from "../erweiterung";
import { ORG_A, alsRolle, beteiligungDaten, rendereApp, spieleApi } from "../test/hilfen";

// Chronik der Position (Issue #713): Reiter der Erweiterungen bringen eigene Quellen mit; sie erscheinen nur, wenn die Akte den Reiter zeigt.
const url = `/companies/${ORG_A}?tab=timeline`;
const eintraege = async () => within(await screen.findByRole("list", { name: "Chronik" })).getAllByRole("listitem");

const laden = vi.fn(async (k: { beteiligungId: string }) => (t: unknown, sprache: string) => [
  { id: "e1", datum: "2026-08-20", titel: `Beispielereignis ${k.beteiligungId === beteiligungDaten.beteiligung.id ? "ok" : "falsch"} ${sprache}`, zusatz: "Zusatztext" },
  { id: "e2", datum: "2027-02-01", titel: "Nach dem Stichtag" },
]);

meldeErweiterungAn({
  name: "chronik-beispiel",
  beteiligungReiter: [{ id: "beispiel", gruppe: "kennzahlen", tab: "metrics", unter: "beispiel", label: () => "Beispielreiter", bereich: "kennzahlen", inhalt: () => <p>Inhalt</p>, chronik: laden }],
});

describe("Chronik mit Quellen der Erweiterungen", () => {
  it("zeigt die Einträge des Reiters bis zum Stichtag, mit eigener Art im Filter und Link zum Reiter", async () => {
    laden.mockClear();
    spieleApi();
    rendereApp(url);
    await waitFor(async () => expect((await eintraege()).some((li) => li.textContent?.includes("Beispielereignis ok de"))).toBe(true));
    const liste = await eintraege();
    const zeile = liste.find((li) => li.textContent?.includes("Beispielereignis"))!;
    expect(zeile.textContent).toContain("Beispielreiter");
    expect(zeile.textContent).toContain("Zusatztext");
    expect(within(zeile).getByRole("link", { name: "Zum Reiter „Beispielreiter“" }).getAttribute("href")).toMatch(/[?&]tab=metrics&subtab=beispiel$/);
    expect(liste.some((li) => li.textContent?.includes("Nach dem Stichtag"))).toBe(false);

    await userEvent.setup().selectOptions(screen.getByLabelText("Art"), "beispiel");
    expect(await eintraege()).toHaveLength(1);
  });

  it("lädt die Quelle nicht, wenn die Akte den Reiter nicht zeigt (ohne Bereich Kennzahlen)", async () => {
    laden.mockClear();
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio", "kontakte"] }) });
    rendereApp(url);
    expect(await screen.findByRole("heading", { level: 2, name: "Chronik" })).toBeTruthy();
    await eintraege();
    expect(laden).not.toHaveBeenCalled();
  });

  it("lädt die Quelle nicht mit Wissensstand", async () => {
    laden.mockClear();
    spieleApi({ [`/api/v1/beteiligungen/${beteiligungDaten.beteiligung.id}`]: { koerper: { ...beteiligungDaten, stand: "2026-10-01T10:00:00.000Z" } } });
    rendereApp(`${url}&stand=2026-10-01T10:00:00.000Z`);
    expect(await screen.findByText(/Mit Wissensstand zeigt die Chronik nur/)).toBeTruthy();
    await eintraege();
    expect(laden).not.toHaveBeenCalled();
  });
});
