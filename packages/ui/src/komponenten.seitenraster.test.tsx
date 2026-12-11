import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Abschnitt, Button, Randnotiz, Seitenraster } from "./index";

describe("Seitenraster, Abschnitt und Randnotiz", () => {
  it("benennt den Abschnitt nach dem Titel in der Randspalte und trennt Rand und Inhalt", () => {
    render(
      <Seitenraster>
        <Abschnitt
          titel="Stichtag"
          unterzeile="Entwurf vom 02.10.2026"
          rand={<Randnotiz aktion={<Button variante="ruhig">Ausgangswert festlegen</Button>}>Für diesen Stichtag fehlt der Ausgangswert.</Randnotiz>}
        >
          <p>Inhalt</p>
        </Abschnitt>
        <Abschnitt titel="Bewertungen" ebene={3}>
          <p>Zweiter</p>
        </Abschnitt>
      </Seitenraster>,
    );
    const abschnitt = screen.getByRole("region", { name: "Stichtag" });
    const rand = abschnitt.querySelector(".cw-abschnitt__rand")!;
    expect(rand.querySelector("h2")?.textContent).toBe("Stichtag");
    expect(rand.textContent).toContain("Entwurf vom 02.10.2026");
    expect(rand.querySelector(".cw-randnotiz")?.textContent).toContain("Ausgangswert festlegen");
    expect(abschnitt.querySelector(".cw-abschnitt__inhalt")?.textContent).toBe("Inhalt");
    expect(screen.getByRole("heading", { level: 3, name: "Bewertungen" })).toBeTruthy();
  });

  it("zeigt eine Marke, markiert den ersten Abschnitt auf Wunsch und färbt eine Randnotiz mit Fehler", () => {
    const { container } = render(
      <Abschnitt marke="A" erster aria-label="Kriterium A" rand={<Randnotiz ton="fehler">Fehlt</Randnotiz>}>
        <p>Frage</p>
      </Abschnitt>,
    );
    const abschnitt = container.querySelector("section")!;
    expect(abschnitt.className).toContain("cw-abschnitt--erster");
    expect(abschnitt.getAttribute("aria-labelledby")).toBeNull();
    expect(abschnitt.querySelector(".cw-abschnitt__marke")?.textContent).toBe("A");
    expect(abschnitt.querySelector(".cw-randnotiz--fehler")).toBeTruthy();
  });
});
