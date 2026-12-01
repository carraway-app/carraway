import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { rendereApp, spieleApi } from "../test/hilfen";

it.each([
  ["de", "Anbieter", "Schlüsselrechte und Datenzugriff für ", ["Erforderlicher Zugriff", "Gelesene Daten", "Daten beim Anbieter", "Schlüssel erstellen", "Empfohlene Mindestrechte"]],
  ["en", "Provider", "Key permissions and data access for ", ["Required access", "Data read", "Data at the provider", "Create a key", "Recommended minimum permissions"]],
] as const)("zeigt für jede CRM-Anbindung die Schlüsselbeschreibung (%s)", async (sprache, auswahlLabel, titel, abschnitte) => {
  localStorage.setItem("carraway.sprache", sprache);
  spieleApi({ "/api/v1/integrations": { koerper: { providers: ["attio", "affinity"], data: [], customFields: [], syncAvailable: false } } });
  rendereApp("/administration?tab=integrationen");
  const person = userEvent.setup();
  const auswahl = await screen.findByRole("combobox", { name: auswahlLabel });
  for (const [id, name, rechte] of [["attio", "Attio", /record_permission:read/], ["affinity", "Affinity", /Companies.*Persons/]] as const) {
    await person.selectOptions(auswahl, id);
    const hinweis = await screen.findByRole("button", { name: titel + name });
    hinweis.focus();
    await person.keyboard("{Enter}");
    const beschreibung = within(screen.getByRole("group", { name: titel + name }));
    for (const abschnitt of abschnitte) expect(beschreibung.getByText(abschnitt)).toBeTruthy();
    expect(beschreibung.getByText(rechte)).toBeTruthy();
    await person.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: titel + name })).toBeNull();
    expect(document.activeElement).toBe(hinweis);
  }
});

it("zeigt die Beschreibungen aller Datenanbieter und meldet fehlende Beschreibungen", async () => {
  const anbieter = [
    ["north-data", "North Data", /Universal Search/],
    ["companies-house", "Companies House", /Filing History/],
    ["firecrawl", "Firecrawl", /sendet den Text der öffentlichen Unternehmensseite/],
  ] as const;
  spieleApi({
    "/api/v1/data-providers": { koerper: { data: [...anbieter, ["weiterer-anbieter", "Weiterer Anbieter"]].map(([id, label]) => ({ id, label, calls: 0, configured: false })) } },
  });
  rendereApp("/administration?tab=data-providers");
  const person = userEvent.setup();
  for (const [, name, text] of anbieter) {
    const titel = "Schlüsselrechte und Datenzugriff für " + name;
    await person.click(await screen.findByRole("button", { name: titel }));
    expect(within(screen.getByRole("group", { name: titel })).getByText(text)).toBeTruthy();
    await person.keyboard("{Escape}");
  }
  expect(screen.getAllByLabelText("API-Schlüssel", { selector: "input" })).toHaveLength(anbieter.length);
  expect(screen.getByText(/Für diesen Anbieter fehlt die Beschreibung/)).toBeTruthy();
});
