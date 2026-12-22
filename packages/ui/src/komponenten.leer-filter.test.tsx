import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Leer } from "./komponenten/Leer";

afterEach(cleanup);

describe("Leerzustand mit gesetztem Filter", () => {
  it("nennt den Filter und bietet das Zurücksetzen statt des eigenen Satzes an", () => {
    const zuruecksetzen = vi.fn();
    const { rerender } = render(<Leer titel="Noch keine Berichte" beschreibung="Ein Bericht wird angelegt." filterZuruecksetzen={zuruecksetzen} />);
    expect(screen.queryByText("Noch keine Berichte")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filter zurücksetzen" }));
    expect(zuruecksetzen).toHaveBeenCalled();
    rerender(<Leer titel="Noch keine Berichte" beschreibung="Ein Bericht wird angelegt." />);
    expect(screen.getByText("Noch keine Berichte")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
