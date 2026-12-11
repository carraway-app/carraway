import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { meldeErweiterungAn } from "../erweiterung";
import { BET_ID, rendereApp, spieleApi } from "../test/hilfen";

it("zeigt gestaltete Kernreiter und öffnet einen Erweiterungsreiter ohne eigenes Symbol per Tastatur", async () => {
  meldeErweiterungAn({
    name: "beispielreiter",
    beteiligungReiter: [
      // Die frühere Gruppe „unternehmen“ steht in der Akte im Abschnitt Kennzahlen, „ablage“ in der Ablage.
      { id: "beispiel", gruppe: "unternehmen", tab: "company", label: () => "Beispiel", inhalt: () => <p>Beispielinhalt</p> },
      { id: "protokoll", gruppe: "ablage", tab: "records", label: () => "Protokoll", inhalt: () => <p>Protokollinhalt</p> },
    ],
  });
  spieleApi();
  const { router } = rendereApp(`/investments/${BET_ID}?tab=company`);
  const reiter = within(await screen.findByRole("tablist", { name: "Kennzahlen" }));
  const kennzahlen = reiter.getByRole("tab", { name: "Kennzahlen" });
  expect(kennzahlen.querySelector('svg[data-glyph="ChartLineUp"][aria-hidden="true"]')).toBeTruthy();
  const beispiel = reiter.getByRole("tab", { name: "Beispiel" });
  expect(beispiel.querySelector("svg")).toBeNull();
  kennzahlen.focus();
  await userEvent.setup().keyboard("{End}{Enter}");
  expect(await screen.findByRole("tabpanel", { name: "Beispiel" })).toBeTruthy();
  await waitFor(() => expect(router.state.location.search).toMatchObject({ unter: "beispiel" }));

  await userEvent.setup().click(within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ })).getByRole("link", { name: "Ablage" }));
  const ablage = within(await screen.findByRole("tablist", { name: "Ablage" }));
  expect(ablage.getAllByRole("tab").map((r) => r.textContent)).toEqual(["Dokumente der Position", "Gremien", "Protokoll", "Dokumente der Firma", "Verknüpft"]);
  expect(ablage.getByRole("tab", { name: "Gremien" }).querySelector('svg[data-glyph="Users"][aria-hidden="true"]')).toBeTruthy();
});
