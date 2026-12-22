import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Betrag } from "./Betrag";

const schmal = (s: string | null) => s?.replace(/\s/g, " ");

describe("Betrag in Tabellen", () => {
  it("zeigt ganze Währungseinheiten und nennt den genauen Wert im Titel", () => {
    render(
      <table>
        <tbody>
          <tr>
            <td>
              <Betrag wert="4512345.67" />
            </td>
            <td>
              <Betrag wert="4512345.67" kurz />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    const [ganz, kurz] = screen.getAllByTitle((t) => schmal(t) === "4.512.345,67 €");
    expect(schmal(ganz!.textContent)).toBe("4.512.346 €");
    expect(schmal(kurz!.textContent)).toBe("4,5 Mio. €");
  });
});
