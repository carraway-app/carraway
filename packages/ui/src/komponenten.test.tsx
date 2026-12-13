import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Rechenschritt } from "@carraway/rechenkern";
import {
  Auswahl,
  Button,
  ButtonLink,
  Delta,
  Etikett,
  Feld,
  Herkunft,
  Hinweis,
  IconButton,
  Kennzahl,
  Leer,
  Logo,
  NavLeiste,
  Schrittfolge,
  Segment,
  Seitenkopf,
  Status,
  Tabelle,
  Textbereich,
  UiSprache,
} from "./index";

describe("Button", () => {
  it("ist ein echter Button mit type=button und Variantenklassen", () => {
    render(<Button variante="gefahr" groesse="l">Bericht erstellen</Button>);
    const b = screen.getByRole("button", { name: "Bericht erstellen" });
    expect(b.tagName).toBe("BUTTON");
    expect(b.getAttribute("type")).toBe("button");
    expect(b.className).toContain("cw-button--gefahr");
    expect(b.className).toContain("cw-button--l");
  });

  it("Icon-Button trägt aria-label und verlangt es im Typ", () => {
    render(<IconButton icon={<svg />} aria-label="Zeile löschen" />);
    const b = screen.getByRole("button", { name: "Zeile löschen" });
    expect(b.className).toContain("cw-button--icon");
    // @ts-expect-error aria-label fehlt
    void (<Button icon={<svg />} />);
  });

  it("beschäftigt: behält den Fokus, löst aber weder Klick noch Absenden aus (Entscheidung 563)", () => {
    const klick = vi.fn();
    const absenden = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const { rerender } = render(
      <form onSubmit={absenden}>
        <Button type="submit" onClick={klick}>Speichern</Button>
      </form>,
    );
    const b = screen.getByRole("button", { name: "Speichern" });
    b.focus();
    fireEvent.click(b);
    expect(klick).toHaveBeenCalledTimes(1);
    expect(absenden).toHaveBeenCalledTimes(1);

    rerender(
      <form onSubmit={absenden}>
        <Button type="submit" onClick={klick} beschaeftigt>Speichern</Button>
      </form>,
    );
    expect(document.activeElement).toBe(b);
    expect(b.hasAttribute("disabled")).toBe(false);
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(b);
    fireEvent.click(b);
    expect(klick).toHaveBeenCalledTimes(1);
    expect(absenden).toHaveBeenCalledTimes(1);

    rerender(
      <form onSubmit={absenden}>
        <Button type="submit" onClick={klick} beschaeftigt={false}>Speichern</Button>
      </form>,
    );
    expect(b.hasAttribute("aria-disabled")).toBe(false);
    expect(b.hasAttribute("aria-busy")).toBe(false);
    fireEvent.click(b);
    expect(klick).toHaveBeenCalledTimes(2);
    expect(absenden).toHaveBeenCalledTimes(2);
  });

  it("beschäftigt: auch ein Knopf außerhalb des Formulars (Attribut form) sendet nicht ab", () => {
    const absenden = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <>
        <form id="f-test" onSubmit={absenden} />
        <Button type="submit" form="f-test" beschaeftigt>Anlegen</Button>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(absenden).not.toHaveBeenCalled();
  });

  it("ButtonLink ist ein <a>", () => {
    render(<ButtonLink href="/bericht">Bericht öffnen</ButtonLink>);
    expect(screen.getByRole("link", { name: "Bericht öffnen" }).getAttribute("href")).toBe("/bericht");
  });
});

describe("Feld", () => {
  it("verbindet Label, Hilfe und Fehler", () => {
    const { rerender } = render(<Feld label="Stichtag" hilfe="Format TT.MM.JJJJ" />);
    const mitHilfe = screen.getByLabelText("Stichtag");
    expect(mitHilfe.getAttribute("aria-invalid")).toBeNull();
    expect(mitHilfe.getAttribute("aria-describedby")).toBeTruthy();

    rerender(<Feld label="Stichtag" hilfe="Format TT.MM.JJJJ" fehler="Datum fehlt" />);
    const feld = screen.getByLabelText("Stichtag");
    expect(feld.getAttribute("aria-invalid")).toBe("true");
    const meldung = document.getElementById(feld.getAttribute("aria-describedby")!);
    expect(meldung?.textContent).toBe("Datum fehlt");
  });
});

describe("Auswahl und Textbereich", () => {
  it("verbinden Label, Hilfe und Fehler wie Feld", () => {
    const { rerender } = render(
      <>
        <Auswahl label="Instrument" hilfe="Art der Beteiligung">
          <option value="a">Darlehen</option>
        </Auswahl>
        <Textbereich label="Protokoll" hilfe="Freitext" />
      </>,
    );
    expect(screen.getByLabelText("Instrument").tagName).toBe("SELECT");
    expect(screen.getByLabelText("Protokoll").tagName).toBe("TEXTAREA");
    rerender(
      <>
        <Auswahl label="Instrument" fehler="Pflichtfeld">
          <option value="a">Darlehen</option>
        </Auswahl>
        <Textbereich label="Protokoll" fehler="Zu lang" />
      </>,
    );
    for (const [name, text] of [["Instrument", "Pflichtfeld"], ["Protokoll", "Zu lang"]] as const) {
      const feld = screen.getByLabelText(name);
      expect(feld.getAttribute("aria-invalid")).toBe("true");
      expect(document.getElementById(feld.getAttribute("aria-describedby")!)?.textContent).toBe(text);
    }
  });
});

describe("Segment", () => {
  it("setzt aria-pressed und meldet Wechsel", () => {
    const onChange = vi.fn();
    render(<Segment aria-label="Ansicht" options={[{ wert: "a", label: "Tabelle" }, { wert: "b", label: "Karten" }]} value="a" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Tabelle" }).getAttribute("aria-pressed")).toBe("true");
    const karten = screen.getByRole("button", { name: "Karten" });
    expect(karten.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(karten);
    expect(onChange).toHaveBeenCalledWith("b");
  });
});

describe("Status", () => {
  it("zeigt Standardtexte je Variante und Sprache", () => {
    const { rerender } = render(<Status variante="beispiel" />);
    expect(screen.getByText("Beispieldaten").className).toContain("cw-status--beispiel");
    rerender(<UiSprache sprache="en"><Status variante="freigegeben" /></UiSprache>);
    expect(screen.getByText("Approved").className).toContain("cw-status--freigegeben");
  });
});

describe("Delta", () => {
  it("Anstieg mit ▲ im deutschen Format", () => {
    const { container } = render(<Delta wert={8.4} />);
    expect(container.textContent).toContain("▲");
    expect(container.textContent?.replace(/\u00a0/g, " ")).toContain("8,4 %");
    expect(container.firstElementChild?.className).toBe("cw-delta");
  });
  it("Rückgang mit ▼ und negativer Klasse", () => {
    const { container } = render(<Delta wert={-3.25} />);
    expect(container.textContent).toContain("▼");
    expect(container.firstElementChild?.className).toContain("cw-delta--minus");
  });
  it("Null mit ± und Nullklasse (auch nach Rundung)", () => {
    const { container } = render(<Delta wert={0.04} />);
    expect(container.textContent).toContain("±");
    expect(container.firstElementChild?.className).toContain("cw-delta--null");
  });
  it("englisches Format und Screenreader-Text", () => {
    render(<UiSprache sprache="en"><Delta wert={8.4} /></UiSprache>);
    expect(screen.getByText(/Increase/)).toBeTruthy();
    expect(document.body.textContent).toContain("8.4%");
  });
});

describe("Kennzahl", () => {
  it("öffnet die Herkunft über die gesamte Kachel, wenn ein Rechenweg verfügbar ist", () => {
    const onHerkunft = vi.fn();
    const { rerender } = render(<Kennzahl titel="TVPI" wert="1,42x" hervorgehoben onHerkunft={onHerkunft} delta={<Delta wert={2} />} />);
    const kachel = screen.getByRole("button", { name: /^TVPI 1,42x .*2,0\s%$/, description: "Herkunft von TVPI anzeigen" });
    expect(kachel.contains(screen.getByText("TVPI"))).toBe(true);
    expect(kachel.contains(screen.getByText("1,42x"))).toBe(true);
    fireEvent.click(screen.getByText("1,42x"));
    expect(onHerkunft).toHaveBeenCalledOnce();
    expect(screen.getByText("1,42x").parentElement?.className).toContain("cw-kennzahl--hervorgehoben");
    expect(screen.getByText("1,42x").parentElement?.className).not.toContain("cw-kennzahl--ziel");
    rerender(<Kennzahl titel="TVPI" wert="1,42x" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("mit onZiel springt die Kachel; der Rechenweg ist ein eigener Knopf daneben, nicht darin", () => {
    const onZiel = vi.fn();
    const onHerkunft = vi.fn();
    render(<Kennzahl titel="TVPI" wert="1,42x" onZiel={onZiel} zielLabel="TVPI: zu den Bewertungen" onHerkunft={onHerkunft} />);
    const ziel = screen.getByRole("button", { name: "TVPI: zu den Bewertungen" });
    const rechenweg = screen.getByRole("button", { name: "Herkunft von TVPI anzeigen" });
    expect(ziel.contains(rechenweg)).toBe(false);
    expect(ziel.querySelector("button")).toBeNull();
    expect(rechenweg.querySelector("svg[data-glyph]")).not.toBeNull();
    fireEvent.click(ziel);
    expect(onZiel).toHaveBeenCalledOnce();
    expect(onHerkunft).not.toHaveBeenCalled();
    fireEvent.click(rechenweg);
    expect(onHerkunft).toHaveBeenCalledOnce();
    expect(onZiel).toHaveBeenCalledOnce();
  });
  it("mit onZiel ohne onHerkunft gibt es keinen Rechenweg-Knopf", () => {
    render(<Kennzahl titel="TVPI" wert="1,42x" onZiel={() => {}} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
  it("nennt Titel und Wert auf Englisch und erhält zusätzliche Beschreibungen", () => {
    render(
      <UiSprache sprache="en">
        <Kennzahl titel="TVPI" wert={<strong>1.42x</strong>} onHerkunft={() => {}} aria-describedby="stichtag" />
        <p id="stichtag">As of 30/09/2026</p>
      </UiSprache>,
    );
    expect(screen.getByRole("button", { name: "TVPI 1.42x", description: "Show origin of TVPI As of 30/09/2026" })).toBeTruthy();
  });
});

describe("Herkunft", () => {
  const schritte: Rechenschritt[] = [
    { zeichen: "", bezeichnung: "Einzahlungen", wert: "10.000.000" },
    { zeichen: "+", bezeichnung: "Ausschüttungen", wert: "4.000.000" },
    { zeichen: "÷", bezeichnung: "Eingezahltes Kapital", wert: "10.000.000" },
    { zeichen: "=", bezeichnung: "DPI", wert: "0,40" },
  ];
  it("zeigt jeden Schritt in der Reihenfolge, Stichtag und Quellen", () => {
    render(<Herkunft titel="DPI" stichtag="2026-09-30" schritte={schritte} quellen={[{ label: "Vorgang 1", href: "#v1" }]} />);
    const eintraege = screen.getAllByRole("listitem").filter((li) => li.closest("ol"));
    expect(eintraege.map((li) => li.textContent)).toEqual(["Einzahlungen10.000.000", "+Ausschüttungen4.000.000", "÷Eingezahltes Kapital10.000.000", "=DPI0,40"]);
    expect(eintraege[3]?.className).toBe("cw-herkunft__ergebnis");
    expect(screen.getByText(/30\.09\.2026/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Vorgang 1" }).getAttribute("href")).toBe("#v1");
  });
  it("Stichtag englisch", () => {
    render(<UiSprache sprache="en"><Herkunft titel="DPI" stichtag="2026-09-30" schritte={schritte} /></UiSprache>);
    expect(screen.getByText(/30\/09\/2026/)).toBeTruthy();
  });
});

describe("Tabelle", () => {
  interface Zeile { id: number; name: string; betrag: number }
  const zeilen: Zeile[] = [{ id: 1, name: "Unternehmen A", betrag: 100 }, { id: 2, name: "Unternehmen B", betrag: 200 }];
  const spalten = [
    { schluessel: "name", kopf: "Name", zelle: (z: Zeile) => z.name, sortierbar: true },
    { schluessel: "betrag", kopf: "Betrag", zelle: (z: Zeile) => z.betrag, zahl: true },
  ];
  it("rendert Kopf, Zeilen, aria-sort, Auswahl und scrollbare Hülle", () => {
    const onSortieren = vi.fn();
    const { container } = render(
      <Tabelle beschriftung="Beteiligungen" spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} ausgewaehlt={(z) => z.id === 2} sortierung={{ schluessel: "name", richtung: "ab" }} onSortieren={onSortieren} />,
    );
    expect(screen.getByRole("region", { name: "Beteiligungen" }).className).toBe("cw-tabelle-huelle");
    expect(screen.getByRole("columnheader", { name: /Name/ }).getAttribute("aria-sort")).toBe("descending");
    expect(screen.getByRole("columnheader", { name: "Betrag" }).className).toBe("cw-zahl");
    expect(screen.getByRole("cell", { name: "200" }).className).toBe("cw-zahl");
    const rows = container.querySelectorAll("tbody tr");
    expect(rows[1]?.getAttribute("aria-current")).toBe("true");
    expect(rows[0]?.getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nach Name sortieren" }));
    expect(onSortieren).toHaveBeenCalledWith("name");
  });
});

describe("NavLeiste", () => {
  const gruppen = [
    { id: "a", label: "Übersicht", items: [{ id: "fonds", href: "/a", label: "Fonds", aktiv: true }, { id: "kontakte", href: "/b", label: "Kontakte" }] },
    { id: "b", label: "Finanzen", items: [{ id: "journal", href: "/c", label: "Journal" }] },
  ];
  it("markiert den aktiven Eintrag mit aria-current und benennt die Navigation", () => {
    render(<NavLeiste gruppen={gruppen} />);
    expect(screen.getByRole("navigation", { name: "Hauptnavigation" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Fonds" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Kontakte" }).getAttribute("aria-current")).toBeNull();
  });
  it("ruft onVorladen beim Überfahren und bei Fokus auf", () => {
    const vorladen = vi.fn();
    render(<NavLeiste gruppen={[{ id: "a", label: "", items: [{ id: "f", href: "/a", label: "Fonds", onVorladen: vorladen }] }]} />);
    fireEvent.pointerEnter(screen.getByRole("link", { name: "Fonds" }));
    fireEvent.focus(screen.getByRole("link", { name: "Fonds" }));
    expect(vorladen).toHaveBeenCalledTimes(2);
  });
  it("Gruppenköpfe sind schlichte Überschriften ohne Knopf; jede Gruppe zeigt immer alle Einträge und ist nach ihrem Kopf benannt", () => {
    render(<NavLeiste gruppen={gruppen} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("list", { name: "Übersicht" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kontakte" })).toBeTruthy();
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(1);
  });
  it("Schmal: nur Zeichen, Name als sofortiger Hinweis statt title, keine Gruppenköpfe", () => {
    render(<NavLeiste gruppen={gruppen} schmal />);
    expect(screen.queryByText("Übersicht")).toBeNull();
    const kontakte = screen.getByRole("link", { name: "Kontakte" });
    expect(kontakte.getAttribute("data-hinweis")).toBe("Kontakte");
    expect(kontakte.getAttribute("title")).toBeNull();
  });
  it("englischer Navigationsname", () => {
    render(<UiSprache sprache="en"><NavLeiste gruppen={[]} /></UiSprache>);
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
  });
});

describe("Hinweis", () => {
  it("Info als status, Fehler als alert", () => {
    const { rerender } = render(<Hinweis titel="Stichtag">Werte sind vorläufig.</Hinweis>);
    expect(screen.getByRole("status").textContent).toContain("Werte sind vorläufig.");
    rerender(<Hinweis variante="fehler">Import fehlgeschlagen.</Hinweis>);
    expect(screen.getByRole("alert").className).toContain("cw-hinweis--fehler");
  });
});

describe("Etikett, Leer, Seitenkopf, Logo", () => {
  it("Etikett", () => {
    render(<Etikett>Portfolio</Etikett>);
    expect(screen.getByText("Portfolio").className).toBe("cw-etikett");
  });
  it("Leer nutzt Standardtexte und Aktion, ohne Grafik", () => {
    const { container } = render(<Leer aktion={<Button>Beteiligung erfassen</Button>} />);
    expect(container.querySelector("[aria-hidden='true']")).toBeNull();
    expect(screen.getByText("Noch keine Einträge")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Beteiligung erfassen" })).toBeTruthy();
  });
  it("Leer auf Englisch", () => {
    render(<UiSprache sprache="en"><Leer /></UiSprache>);
    expect(screen.getByText("No entries yet")).toBeTruthy();
  });
  it("Seitenkopf mit h1, Meta-Zeile, Zeitbezug und Aktionen", () => {
    render(<Seitenkopf meta="Fonds" titel="Beispielfonds I" zeitbezug={<Button>Stichtag wählen</Button>} aktionen={<Button>Bericht erstellen</Button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "Beispielfonds I" })).toBeTruthy();
    expect(screen.getByText("Fonds").className).toBe("cw-seitenkopf__meta");
    expect(screen.getAllByRole("button").map((knopf) => knopf.textContent)).toEqual(["Stichtag wählen", "Bericht erstellen"]);
  });
  it("zweizeiliger Seitenkopf: Titel, Zusatz und Stichtag in Zeile 1, Status, Angaben und Aktionen in Zeile 2", () => {
    const { container } = render(
      <Seitenkopf zweizeilig titel="Beispiel GmbH" zusatz="Beispielfonds I" status={<Status variante="freigegeben">Aktiv</Status>} meta="Unternehmen" zeitbezug={<Button>Stichtag wählen</Button>} aktionen={<Button>Bearbeiten</Button>} />,
    );
    const [oben, unten] = [...container.querySelectorAll(".cw-seitenkopf__zeile")];
    expect(container.querySelector(".cw-seitenkopf")?.className).toContain("cw-seitenkopf--zweizeilig");
    expect(oben?.querySelector("h1")?.textContent).toBe("Beispiel GmbH");
    expect(oben?.querySelector(".cw-seitenkopf__zusatz")?.textContent).toBe("Beispielfonds I");
    expect(oben?.querySelector("button")?.textContent).toBe("Stichtag wählen");
    expect(unten?.querySelector(".cw-seitenkopf__unterzeile")?.textContent).toBe("AktivUnternehmen");
    expect(unten?.querySelector(".cw-seitenkopf__aktionen button")?.textContent).toBe("Bearbeiten");
  });
  it("Seitenkopf: Angaben und Info-Symbol stehen auf der Grundlinie des Titels", () => {
    const css = readFileSync("src/styles/komponenten.css", "utf8");
    expect(css).toMatch(/\.cw-seitenkopf__text \{[^}]*align-items: baseline/);
    expect(css).toMatch(/\.cw-seitenkopf__meta \{[^}]*align-items: baseline/);
  });
  it("Ebenen (Kontor): Karte als gerahmter Bereich auf dem Grund, Bereich im Bereich wird zum Unterabschnitt mit Haarlinie", () => {
    const css = readFileSync("src/styles/komponenten.css", "utf8");
    expect(css).toMatch(/\.cw-karte \{[^}]*border: 1px solid var\(--cw-area-line\)[^}]*border-radius: var\(--r-l\)[^}]*background: var\(--cw-bg\)/);
    expect(css).toMatch(/\.cw-abschnitt \{[^}]*border: 1px solid var\(--cw-area-line\)[^}]*background: var\(--cw-bg\)/);
    expect(css).toMatch(/:is\(\.cw-karte, \.app-karte, \.cw-ebene-karte, \.cw-abschnitt[^{]*\{[^}]*border-top: 1px solid var\(--cw-line\)[^}]*background: transparent/);
    // Sprungabschnitt und Detailbereich sind ebenfalls Bereiche; eine Tabelle außerhalb eines Bereichs bekommt selbst einen Rahmen.
    expect(css).toMatch(/\.cw-sprungabschnitt \{[^}]*border: 1px solid var\(--cw-area-line\)/);
    expect(css).toMatch(/\.cw-tabelle-rahmen:not\([^{]*\{[^}]*border: 1px solid var\(--cw-area-line\)/);
    expect(css).not.toContain("data-flaeche");
  });
  it("Logo mit Namen; das Zeichen folgt dem Thema in fester Fassung, auf dunklem Grund die helle Fassung", () => {
    const { rerender } = render(<Logo />);
    expect(screen.getByRole("img", { name: "Carraway" }).className).toBe("cw-logo");
    const logo = screen.getByRole("img", { name: "Carraway" });
    expect(logo.querySelector(".cw-logo__wort")?.textContent).toBe("Carraway");
    expect(logo.querySelector(".cw-logo__zeichen")).toBeTruthy();
    const css = readFileSync("src/styles/komponenten.css", "utf8");
    // Feste Fassungen statt prefers-color-scheme im Bild: das Thema der Anwendung kann vom Betriebssystem abweichen.
    expect(css).toMatch(/:root\[data-theme="hell"\] \{[^}]*carraway-mark-tinte\.svg/);
    expect(css).toMatch(/\.cw-logo--licht \{[^}]*carraway-mark-licht\.svg[^}]*carraway-mark-gross-licht\.svg/);
    expect(css).toMatch(/@container \(width > 32px\)[^{]*\{\s*\.cw-logo__zeichen::before[^}]*--logo-zeichen-gross/);
    for (const datei of ["carraway-mark-licht.svg", "carraway-mark-tinte.svg", "carraway-mark-gross-licht.svg", "carraway-mark-gross-tinte.svg"]) {
      expect(readFileSync(`src/zeichen/${datei}`, "utf8")).not.toContain("prefers-color-scheme");
    }
    rerender(<Logo nurZeichen className="cw-logo--licht" />);
    expect(screen.getByRole("img", { name: "Carraway" }).textContent).toBe("");
    expect(screen.getByRole("img", { name: "Carraway" }).className).toBe("cw-logo cw-logo--licht");
  });
});

describe("Feinschliff (Sichtprüfung Etappe 4)", () => {
  const css = readFileSync("src/styles/komponenten.css", "utf8");
  const regel = (selektor: string) => css.split("\n").find((z) => z.startsWith(`${selektor} {`)) ?? "";

  it("Seitenkopf: einzeiliger Kontextkopf, Titel mit Sprache, gekürzt statt umbrochen", () => {
    render(<Seitenkopf titel="Wachstumsfinanzierung Beispiel-Unternehmen" titelSprache="de" status={<span>Aktiv</span>} mehr={[{ id: "x", label: "Export" }]} info="Erklärung der Seite" />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.getAttribute("lang")).toBe("de");
    const titel = regel(".cw-seitenkopf__titel");
    expect(titel).toContain("white-space: nowrap");
    expect(titel).toContain("text-overflow: ellipsis");
    expect(titel).not.toContain("anywhere");
    // Weitere Aktionen sichtbar im Menü „⋯“, die Erklärung hinter einem Info-Symbol
    expect(screen.getByRole("button", { name: "Weitere Aktionen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Erklärung" })).toBeTruthy();
    expect(screen.queryByText("Erklärung der Seite")).toBeNull();
  });

  it("Kennzahl: Wert einzeilig, Schrift schrumpft mit der Zeichenzahl", () => {
    const { container } = render(<Kennzahl titel="NAV" wert="8,3 Mio. €" />);
    const wert = container.querySelector<HTMLElement>(".cw-kennzahl__wert")!;
    expect(wert.style.getPropertyValue("--zeichen")).toBe("10");
    expect(regel(".cw-kennzahl__wert")).toContain("white-space: nowrap");
    expect(regel(".cw-kennzahl")).toContain("container-type: inline-size");
  });
});

describe("Schrittfolge", () => {
  const schritte = [
    { id: "a", label: "Berechnet" },
    { id: "b", label: "Geprüft" },
    { id: "c", label: "Gebucht" },
  ];
  it("markiert erledigt, aktuell und offen in Text und aria-current", () => {
    render(<Schrittfolge schritte={schritte} aktuell="b" aria-label="Status" />);
    const punkte = screen.getAllByRole("listitem");
    expect(punkte[0]!.textContent).toContain("erledigt");
    expect(punkte[1]!.getAttribute("aria-current")).toBe("step");
    expect(punkte[1]!.textContent).toContain("aktueller Schritt");
    expect(punkte[2]!.textContent).toContain("offen");
  });
  it("ohne aktuellen Schritt ist alles offen, englisch mit eigenen Texten", () => {
    render(<UiSprache sprache="en"><Schrittfolge schritte={schritte} aktuell={null} /></UiSprache>);
    for (const p of screen.getAllByRole("listitem")) expect(p.textContent).toContain("pending");
  });
});
