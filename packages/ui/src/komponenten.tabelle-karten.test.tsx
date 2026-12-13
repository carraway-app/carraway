import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tabelle, type TabelleSpalte } from "./index";

interface Zeile { id: string; name: string; ort: string }
const spalten: TabelleSpalte<Zeile>[] = [
  { schluessel: "name", kopf: "Name", zeilenkopf: true, zelle: (z) => z.name },
  { schluessel: "ort", kopf: "Ort", zelle: (z) => z.ort },
  { schluessel: "symbol", kopf: <span>Symbol</span>, zelle: () => "x" },
];
const zeilen: Zeile[] = [{ id: "1", name: "Erste Beispiel GmbH", ort: "Beispielstadt" }];

describe("Tabelle: Karten für Listen", () => {
  it("setzt ausdrückliche Rollen und den Spaltennamen je Wert, damit die Karte Beschriftung und Tabellensemantik behält", () => {
    render(<Tabelle karten beschriftung="Liste" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} aktionen={() => [{ id: "a", label: "Öffnen", onClick: () => {} }]} />);
    const tabelle = screen.getByRole("table", { name: "Liste" });
    expect(tabelle.getAttribute("role")).toBe("table");
    expect(tabelle.classList.contains("cw-tabelle--karten")).toBe(true);
    const zeile = within(tabelle).getAllByRole("row").at(-1)!;
    expect(zeile.getAttribute("role")).toBe("row");
    const kopf = within(zeile).getByRole("rowheader");
    expect(kopf.textContent).toBe("Erste Beispiel GmbH");
    expect(kopf.getAttribute("data-kopf")).toBe("Name");
    const zellen = within(zeile).getAllByRole("cell");
    expect(zellen[0]!.getAttribute("data-kopf")).toBe("Ort");
    // Ein Kopf, der kein Text ist, ergibt keine Beschriftung; die Aktionszelle hat keine.
    expect(zellen[1]!.hasAttribute("data-kopf")).toBe(false);
    expect(zellen[2]!.classList.contains("cw-tabelle__aktion")).toBe(true);
  });

  it("lässt Tabellen ohne `karten` unverändert", () => {
    render(<Tabelle beschriftung="Zahlen" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} />);
    const tabelle = screen.getByRole("table", { name: "Zahlen" });
    expect(tabelle.hasAttribute("role")).toBe(false);
    expect(tabelle.querySelector("[data-kopf], tr[role]")).toBeNull();
  });
});
