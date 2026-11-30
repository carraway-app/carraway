import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { meldeErweiterungAn } from "../erweiterung";
import { rendereApp, spieleApi } from "../test/hilfen";

it("öffnet ein bestehendes Erweiterungsziel über gruppe und nach und zeigt ein Symbol", async () => {
  meldeErweiterungAn({
    name: "beispielverwaltung",
    verwaltungBereiche: [{
      id: "beispiel",
      gruppe: "vorgaben",
      nach: "datenanbieter",
      label: () => "Beispielverwaltung",
      inhalt: () => <p>Beispielinhalt</p>,
    }],
  });
  spieleApi();
  rendereApp("/administration?tab=beispiel");
  expect(await screen.findByRole("link", { name: "Kontakte und Anbindungen", current: "page" })).toBeTruthy();
  const reiter = within(await screen.findByRole("tablist", { name: "Kontakte und Anbindungen" })).getAllByRole("tab");
  expect(reiter.slice(-2).map(tab => tab.textContent)).toEqual(["Datenanbieter", "Beispielverwaltung"]);
  expect(reiter.at(-1)?.querySelector('svg[data-glyph="FileText"]')).toBeTruthy();
  expect(within(await screen.findByRole("tabpanel", { name: "Beispielverwaltung" })).getByText("Beispielinhalt")).toBeTruthy();
});
