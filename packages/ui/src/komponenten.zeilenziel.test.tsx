import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tabelle } from "./komponenten/Tabelle";

afterEach(cleanup);

describe("Zeilenziel der Tabelle", () => {
  it("öffnet das Ziel beim Klick auf die Zeile, aber nicht über Bedienelemente oder mit Zusatztasten", () => {
    const oeffnen = vi.fn();
    const andere = vi.fn();
    render(
      <Tabelle
        beschriftung="Läufe"
        zeilen={["eins"]}
        zeilenSchluessel={(z) => z}
        spalten={[
          { schluessel: "name", kopf: "Name", zeilenZiel: true, zelle: (z) => <a href="#x" onClick={(e) => { e.preventDefault(); oeffnen(); }}>{z}</a> },
          { schluessel: "stand", kopf: "Stand", zelle: () => "offen" },
          { schluessel: "aktion", kopf: "Aktion", zelle: () => <button type="button" onClick={andere}>Prüfen</button> },
        ]}
      />,
    );
    fireEvent.click(screen.getByText("offen"));
    expect(oeffnen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Prüfen" }));
    fireEvent.click(screen.getByText("offen"), { ctrlKey: true });
    expect(andere).toHaveBeenCalledTimes(1);
    expect(oeffnen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("link", { name: "eins" }));
    expect(oeffnen).toHaveBeenCalledTimes(2);
  });
});
