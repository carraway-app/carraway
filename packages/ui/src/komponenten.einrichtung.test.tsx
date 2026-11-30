import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Fortschrittsring, Popover, Schrittliste, UiSprache } from "./index";

describe("Fortschrittsring", () => {
  it("nennt den Stand als Text und als Wert", () => {
    render(<Fortschrittsring wert={3} max={5} aria-label="3 von 5 erledigt" />);
    const ring = screen.getByRole("progressbar", { name: "3 von 5 erledigt" });
    expect(ring.getAttribute("aria-valuenow")).toBe("3");
    expect(ring.getAttribute("aria-valuemax")).toBe("5");
    expect(ring.getAttribute("aria-valuetext")).toBe("3 von 5 erledigt");
  });

  it("begrenzt Werte außerhalb des Bereichs", () => {
    render(<Fortschrittsring wert={9} max={5} aria-label="voll" />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("5");
  });
});

describe("Schrittliste", () => {
  const schritte = [
    { id: "a", titel: "Erster", beschreibung: "Erklärung A", zustand: "erledigt" as const },
    { id: "b", titel: "Zweiter", beschreibung: "Erklärung B", zustand: "offen" as const, naechster: true, aktion: <a href="#b">Los</a> },
    { id: "c", titel: "Dritter", zustand: "gesperrt" as const, hinweis: "Zuerst Zweiter", optional: true },
  ];

  it("nennt den Zustand jedes Schritts im Text und markiert den nächsten", () => {
    render(<UiSprache sprache="de"><Schrittliste aria-label="Einrichtung" schritte={schritte} /></UiSprache>);
    const eintraege = screen.getAllByRole("listitem");
    expect(eintraege[0]!.textContent).toContain("erledigt");
    expect(eintraege[0]!.textContent).not.toContain("Erklärung A");
    expect(eintraege[1]!.getAttribute("aria-current")).toBe("step");
    expect(eintraege[1]!.textContent).toContain("Erklärung B");
    expect(eintraege[2]!.textContent).toMatch(/optional/);
    expect(eintraege[2]!.textContent).toMatch(/nicht verfügbar/);
    expect(eintraege[2]!.textContent).toContain("Zuerst Zweiter");
  });

  it("spricht Englisch", () => {
    render(<UiSprache sprache="en"><Schrittliste aria-label="Setup" schritte={schritte} /></UiSprache>);
    expect(screen.getAllByRole("listitem")[2]!.textContent).toMatch(/not available/);
  });
});

describe("Popover gesteuert", () => {
  function Probe() {
    const [offen, setOffen] = useState(false);
    return <><span data-testid="zustand">{offen ? "offen" : "zu"}</span><Popover aria-label="Fläche" ausloeser="Auf" offen={offen} beiOffen={setOffen} fokusEinfangen><button type="button">Innen</button></Popover></>;
  }

  it("folgt dem Zustand des Aufrufers und setzt den Fokus in die Fläche", () => {
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "Fläche" }));
    expect(screen.getByTestId("zustand").textContent).toBe("offen");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Innen" }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByTestId("zustand").textContent).toBe("zu");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Fläche" }));
  });
});
