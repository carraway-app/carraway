import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FONDS_ID, alsRolle, alsSchmalesFenster, rendereApp, spieleApi } from "../test/hilfen";

/** Bereichsleiste (Entscheidungen 554 und 572): Standard in breiten Fenstern, ohne Schalter. Alle Daten sind erfunden. */
describe("Bereichsleiste", () => {
  it("zeigt ein Zeichen je sichtbarem Fachgebiet und in der Seitenleiste nur die Gruppen des gewählten", async () => {
    spieleApi({});
    rendereApp("/today");
    const leiste = await screen.findByRole("navigation", { name: "Bereiche" });
    const eintraege = within(leiste).getAllByRole("link");
    expect(eintraege.map((e) => e.getAttribute("aria-label"))).toEqual(["Arbeit", "Portfolio", "Fonds und Investoren", "Beziehungen", "Daten"]);
    expect(within(leiste).getByRole("link", { name: "Arbeit" }).getAttribute("aria-current")).toBe("true");
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    expect(within(nav).getByRole("link", { name: /^Heute/ })).toBeTruthy();
    expect(within(nav).queryByRole("link", { name: /^Unternehmen/ })).toBeNull();
    // Pfeiltasten bewegen den Fokus in der Leiste.
    eintraege[0]!.focus();
    fireEvent.keyDown(eintraege[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(eintraege[1]);
    fireEvent.keyDown(eintraege[1]!, { key: "End" });
    expect(document.activeElement).toBe(eintraege[4]);
  });

  it("folgt der Seite und lässt Fachgebiete ohne Recht weg", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["kontakte"], bereicheJeFonds: { [FONDS_ID]: { kontakte: "bearbeiter" } } }) });
    rendereApp("/follow-ups");
    const leiste = await screen.findByRole("navigation", { name: "Bereiche" });
    expect(within(leiste).queryByRole("link", { name: "Portfolio" })).toBeNull();
    expect(within(leiste).getByRole("link", { name: "Beziehungen" }).getAttribute("aria-current")).toBe("true");
  });

  it("markiert in der Verwaltung kein Fachgebiet", async () => {
    spieleApi({});
    rendereApp("/administration");
    const leiste = await screen.findByRole("navigation", { name: "Bereiche" });
    expect(within(leiste).getAllByRole("link").filter((e) => e.getAttribute("aria-current") === "true")).toEqual([]);
  });

  it("trägt unten Einrichtung und Konto: nur Initialen, Name, Konto und Rechtliches im Menü", async () => {
    spieleApi({});
    const nutzer = userEvent.setup();
    rendereApp("/today");
    const fuss = (await screen.findByRole("navigation", { name: "Bereiche" })).closest(".app-gebiete")!.querySelector(".app-gebiete__fuss")!;
    const konto = within(fuss as HTMLElement).getByRole("button", { name: /^Kontomenü: / });
    expect(konto.textContent).not.toMatch(/Vera Beispiel/);
    await nutzer.click(konto);
    expect(screen.getByRole("menu", { name: "Kontomenü" }).textContent).toContain("Vera Beispiel");
    // Die Seitenleiste daneben hat keinen eigenen Fuß mehr.
    expect(screen.getByRole("complementary", { name: "Seitenleiste" }).querySelector(".app-seitenleiste__fuss")).toBeNull();
  });

  it("fehlt im schmalen Fenster; dort trägt die Schublade die ganze Navigation und den Fuß", async () => {
    alsSchmalesFenster();
    spieleApi({});
    rendereApp("/today");
    await screen.findByRole("navigation", { name: "Hauptnavigation" });
    expect(screen.queryByRole("navigation", { name: "Bereiche" })).toBeNull();
    expect(screen.getByRole("complementary", { name: "Seitenleiste" }).querySelector(".app-seitenleiste__fuss")).not.toBeNull();
  });
});
