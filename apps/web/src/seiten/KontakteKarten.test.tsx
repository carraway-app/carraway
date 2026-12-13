import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rendereApp, spieleApi } from "../test/hilfen";

/** Fenster unter 600 px: Das Datengitter zeigt seine Zeilen als Karten (Entscheidung 574). */
function alsTelefon() {
  vi.stubGlobal("matchMedia", (abfrage: string) => ({ matches: abfrage === "(max-width: 599px)", media: abfrage, addEventListener: () => undefined, removeEventListener: () => undefined }));
}
const zelle = (grid: HTMLElement, zeile: number, spalte: number) => grid.querySelector<HTMLElement>(`[data-z="${zeile}:${spalte}"]`)!;

afterEach(() => vi.unstubAllGlobals());

describe("Tabelle der Datensätze in schmalen Fenstern: Karten", () => {
  it("zeigt jede Zeile als Karte mit beschrifteten Werten und behält Kopf, Auswahl und Tastatur", async () => {
    alsTelefon();
    spieleApi();
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    const grid = await screen.findByRole("grid", { name: "Unternehmen" });
    expect(grid.hasAttribute("data-karten")).toBe(true);
    const [kopf, erste] = within(grid).getAllByRole("row");
    // Die Karten bekommen kein festes Spaltenraster und keine feste Höhe; ihre Höhe wird gemessen.
    expect(erste!.style.gridTemplateColumns).toBe("");
    expect(erste!.style.height).toBe("");
    expect(kopf!.style.gridTemplateColumns).toBe("");
    // Jeder Wert außer dem Titel trägt den Namen seiner Spalte, der Titel nicht.
    const koepfe = within(kopf!).getAllByRole("columnheader").slice(1, -1);
    expect(zelle(grid, 0, 0).hasAttribute("data-feldname")).toBe(false);
    expect(zelle(grid, 0, 1).getAttribute("data-feldname")).toBe(koepfe[1]!.textContent);
    // Breitengriffe und Ziehen der Köpfe entfallen, Sortieren bleibt.
    expect(kopf!.querySelector("[draggable]")).toBeNull();
    const nameKopf = koepfe[0]!;
    await nutzer.click(within(nameKopf).getByRole("button"));
    await waitFor(() => expect(nameKopf.getAttribute("aria-sort")).not.toBe("none"));
    // Auswahl für Sammelaktionen.
    await nutzer.click(within(within(grid).getAllByRole("row")[1]!).getByRole("checkbox"));
    expect(await screen.findByText(/1 ausgewählt/)).toBeTruthy();
    // Tastatur wie im Gitter: Pfeil nach unten wechselt die Karte, nach rechts das Feld.
    zelle(grid, 0, 0).focus();
    await nutzer.keyboard("{ArrowDown}{ArrowRight}");
    await waitFor(() => expect(document.activeElement).toBe(zelle(grid, 1, 1)));
  });

  it("lässt die Tabelle ab 600 px unverändert", async () => {
    spieleApi();
    rendereApp("/contacts");
    const grid = await screen.findByRole("grid", { name: "Unternehmen" });
    expect(grid.hasAttribute("data-karten")).toBe(false);
    const erste = within(grid).getAllByRole("row")[1]!;
    expect(erste.style.gridTemplateColumns).not.toBe("");
    expect(erste.style.height).toBe("40px");
    expect(grid.querySelector("[data-feldname]")).toBeNull();
  });

  it("legt die Karten über data-karten fest und richtet die Schnellaktionen der Karten in der Akte aus", () => {
    const css = readFileSync(resolve(process.cwd(), "src/crm.css"), "utf8");
    expect(css).toMatch(/\.app-gitter\[data-karten\] \.app-gitter__griff \{ display: none; \}/);
    expect(css).toMatch(/\.app-gitter\[data-karten\] :is\(\.app-gitter__links, \.app-gitter__rechts\) \{ position: static;/);
    expect(css).toMatch(/content: attr\(data-feldname\)/);
    expect(css).toMatch(/\.cw-tabelle--karten \.app-schnell__platz \{ display: none; \}/);
  });
});
