import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tabelle, type TabelleSpalte } from "./index";

interface Zeile {
  id: number;
  name: string;
  betrag: string;
}
const zeilen: Zeile[] = [
  { id: 1, name: "Alpha", betrag: "10,00" },
  { id: 2, name: "Beta", betrag: "5,50" },
];
const spalten: TabelleSpalte<Zeile>[] = [
  { schluessel: "name", kopf: "Name", zelle: (z) => z.name },
  { schluessel: "betrag", kopf: "Betrag", zahl: true, zelle: (z) => z.betrag },
];

describe("Tabelle: Summenzeile", () => {
  it("setzt die Fußzeile als tfoot mit Zeilenkopf in der ersten Zelle und rechtsbündigen Zahlenzellen", () => {
    render(<Tabelle dicht beschriftung="Posten" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} fusszeile={{ name: "Summe", betrag: "15,50" }} />);
    const tabelle = screen.getByRole("table");
    const fuss = tabelle.querySelector("tfoot")!;
    expect(fuss).toBeTruthy();
    const kopf = within(fuss).getByRole("rowheader", { name: "Summe" });
    expect(kopf.getAttribute("scope")).toBe("row");
    const zahl = within(fuss).getByRole("cell", { name: "15,50" });
    expect(zahl.className).toContain("cw-zahl");
    // Die Fußzeile steht nach dem Körper.
    expect(tabelle.lastElementChild).toBe(fuss);
  });

  it("lässt die Fußzeile ohne Angabe, ohne Zeilen und beim Laden weg und ergänzt die Aktionsspalte leer", () => {
    const { rerender } = render(<Tabelle beschriftung="Posten" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} />);
    expect(document.querySelector("tfoot")).toBeNull();
    rerender(<Tabelle beschriftung="Posten" spalten={spalten} zeilen={[]} zeilenSchluessel={(z) => z.id} fusszeile={{ name: "Summe" }} />);
    expect(document.querySelector("tfoot")).toBeNull();
    rerender(<Tabelle laedt beschriftung="Posten" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} fusszeile={{ name: "Summe" }} />);
    expect(document.querySelector("tfoot")).toBeNull();
    rerender(<Tabelle beschriftung="Posten" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} aktionen={() => []} fusszeile={{ name: "Summe" }} />);
    expect(document.querySelectorAll("tfoot tr > *")).toHaveLength(3);
  });
});

describe("Tabelle: Gruppen und Zwischensummen", () => {
  const gruppiert = [
    { id: 1, name: "Alpha", betrag: "10,00", gruppe: "a" },
    { id: 2, name: "Beta", betrag: "5,50", gruppe: "a" },
    { id: 3, name: "Gamma", betrag: "1,00", gruppe: "b" },
  ];
  it("setzt vor jede Gruppe eine Kopfzeile über alle Spalten und danach die Zwischensumme", () => {
    render(<Tabelle beschriftung="Posten" spalten={spalten} zeilen={gruppiert} zeilenSchluessel={(z) => z.id} aktionen={() => []}
      gruppen={{ schluessel: (z) => z.gruppe, titel: (g) => `Gruppe ${g.toUpperCase()}`, zwischensumme: (g) => (g === "a" ? { name: "Zwischensumme A", betrag: "15,50" } : null) }} />);
    const reihen = Array.from(document.querySelectorAll("tbody tr"));
    expect(reihen.map((r) => r.className || r.textContent)).toEqual(["cw-tabelle__gruppe", "Alpha10,00", "Beta5,50", "cw-tabelle__zwischensumme", "cw-tabelle__gruppe", "Gamma1,00"]);
    const kopf = screen.getByRole("columnheader", { name: "Gruppe A" });
    expect(kopf.getAttribute("scope")).toBe("colgroup");
    expect(kopf.getAttribute("colspan")).toBe("3");
    expect(screen.getByRole("rowheader", { name: "Zwischensumme A" })).toBeTruthy();
    expect(reihen[3]!.children).toHaveLength(3);
  });
});

describe("Tabelle: feste Spalten und Umbruch", () => {
  const alle = (tabelle: HTMLElement) => Array.from(tabelle.querySelectorAll("th, td"));
  it("fixiert standardmäßig die erste Spalte in Kopf, Körper und Fußzeile", () => {
    render(<Tabelle beschriftung="Posten" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} fusszeile={{ name: "Summe", betrag: "15,50" }} />);
    const tabelle = screen.getByRole("table");
    const fest = alle(tabelle).filter((c) => c.classList.contains("cw-fest"));
    // Kopf, zwei Zeilen, Fußzeile
    expect(fest).toHaveLength(4);
    expect(fest.every((c) => c.classList.contains("cw-fest--kante"))).toBe(true);
    expect(tabelle.className).not.toContain("cw-tabelle--fest-2");
  });
  it("festeSpalten={0} schaltet ab, 2 fixiert zwei Spalten", () => {
    const { unmount } = render(<Tabelle beschriftung="A" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} festeSpalten={0} />);
    expect(document.querySelector(".cw-fest")).toBeNull();
    unmount();
    render(<Tabelle beschriftung="B" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} festeSpalten={2} />);
    const tabelle = screen.getByRole("table");
    expect(tabelle.className).toContain("cw-tabelle--fest-2");
    const zeile = tabelle.querySelector("tbody tr")!;
    expect(zeile.children[0]!.className).toContain("cw-fest");
    expect(zeile.children[0]!.className).not.toContain("cw-fest--kante");
    expect(zeile.children[1]!.className).toContain("cw-fest--zweite");
    expect(zeile.children[1]!.className).toContain("cw-fest--kante");
  });
  it("meldet die Scrollkanten in einem Tabellenrahmen mit und ohne fester Spalte", () => {
    const tabelle = (fest: number) => <Tabelle beschriftung="Posten" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} festeSpalten={fest} />;
    const { rerender } = render(tabelle(1));
    const region = screen.getByRole("region", { name: "Posten" });
    const rahmen = region.parentElement!;
    Object.defineProperties(region, { clientWidth: { value: 160 }, scrollWidth: { value: 320 } });
    fireEvent.scroll(region);
    expect(rahmen).toHaveProperty("dataset.rechts", "true");
    expect(rahmen.hasAttribute("data-links")).toBe(false);
    expect(rahmen).toHaveProperty("dataset.fest", "true");

    region.scrollLeft = 60;
    fireEvent.scroll(region);
    expect(rahmen).toHaveProperty("dataset.links", "true");
    expect(rahmen).toHaveProperty("dataset.rechts", "true");
    rerender(tabelle(0));
    expect(rahmen.hasAttribute("data-fest")).toBe(false);
    expect(rahmen).toHaveProperty("dataset.links", "true");
  });
  it("kürzt auch Freitext in einem Element und zeigt strukturierte Zellen vollständig", () => {
    const hinweis = "6 Energieverbrauchsintensität je klimaintensivem Sektor · Sektor A";
    render(<Tabelle beschriftung="C" spalten={[
      ...spalten,
      { schluessel: "bem", kopf: "Bemerkung", umbruch: "vorschau", zelle: () => <span>{hinweis}</span> },
      { schluessel: "status", kopf: "Status und Verlauf", umbruch: "voll", zelle: () => <><strong>Freigegeben</strong><ul><li>Erfasst</li><li>Freigegeben</li></ul></> },
      { schluessel: "aktion", kopf: "Aktion", className: "bewertung-aktion", umbruch: "voll", zelle: () => "Ein Entwurf zu diesem Stichtag ist offen." },
    ]} zeilen={zeilen} zeilenSchluessel={(z) => z.id} />);
    expect(screen.getByRole("columnheader", { name: "Bemerkung" }).className).toContain("cw-tabelle__umbruch");
    const zelle = screen.getAllByRole("cell", { name: hinweis })[0]!;
    expect(within(zelle).getByTitle(hinweis).className).toContain("cw-tabelle__vorschau");
    expect(screen.getByRole("columnheader", { name: "Betrag" }).className).not.toContain("cw-tabelle__umbruch");
    const verlauf = screen.getAllByRole("list")[0]!;
    expect(verlauf.closest(".cw-tabelle__vorschau")).toBeNull();
    expect(verlauf.closest(".cw-tabelle__inhalt")).toBeTruthy();
    const aktion = screen.getAllByText("Ein Entwurf zu diesem Stichtag ist offen.")[0]!;
    expect(aktion.className).toBe("cw-tabelle__inhalt");
    expect(aktion.closest("td")?.classList.contains("bewertung-aktion")).toBe(true);
    expect(screen.getByRole("columnheader", { name: "Aktion" }).classList.contains("bewertung-aktion")).toBe(true);
  });
});
