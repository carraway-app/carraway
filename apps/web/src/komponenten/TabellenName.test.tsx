import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tabelle } from "@carraway/ui";

const spalten = [{ schluessel: "a", kopf: "A", zelle: (z: string) => z }];

describe("Name der Tabelle", () => {
  it("ist ein eigener Bereich, außer der umgebende Abschnitt heißt schon so", () => {
    render(
      <>
        <section aria-label="Rollen"><Tabelle beschriftung="Rollen" spalten={spalten} zeilen={["x"]} zeilenSchluessel={(z) => z} /></section>
        <section aria-label="Konto"><Tabelle beschriftung="Umsätze" spalten={spalten} zeilen={["y"]} zeilenSchluessel={(z) => z} /></section>
      </>,
    );
    expect(screen.getAllByRole("region", { name: "Rollen" })).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Rollen" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Umsätze" })).toBeTruthy();
  });
});
