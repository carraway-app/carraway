import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BET_ID, FONDS_ID, ORG_A, rendereApp, spieleApi } from "../test/hilfen";

/** Liste der Firmen im Portfolio: Filter wirken auf dem Server (API-Test `unternehmensakte`), die Zeilen führen in die Unternehmensakte. */
describe("Unternehmen", () => {
  const firma = { id: ORG_A, name: "Alpha Energie", art: "unternehmen", sektor: "Energie", ort: "Hamburg", beteiligungen: [{ id: BET_ID, instrument: "wandeldarlehen", status: "aktiv", erstinvestment: "2021-05-31", fonds: { id: FONDS_ID, name: "Beispielfonds I", kurzname: "BF I" } }] };

  it("zeigt die Firmen mit ihren Positionen und filtert über die Abfrage", async () => {
    const api = spieleApi({ "/api/v1/companies": { koerper: { daten: [firma] } } });
    const { router } = rendereApp("/companies");
    const tabelle = await screen.findByRole("table", { name: "Unternehmen" });
    expect((await within(tabelle).findByRole("link", { name: "Alpha Energie" })).getAttribute("href")).toBe(`/companies/${ORG_A}?fund=${FONDS_ID}`);
    expect(within(tabelle).getByRole("link", { name: "BF I" })).toBeTruthy();
    const nutzer = userEvent.setup();
    await nutzer.selectOptions(screen.getByLabelText("Status"), "exit");
    await waitFor(() => expect(router.state.location.search).toMatchObject({ positionsstatus: "exit" }));
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/companies").map((a) => a.query.toString())).toContain("status=exited"));
  });

  it("nennt im Leerzustand den Grund und bietet das Zurücksetzen nur bei gesetztem Filter an", async () => {
    spieleApi({ "/api/v1/companies": { koerper: { daten: [] } } });
    const { router } = rendereApp("/companies");
    expect(await screen.findByText("Noch keine Unternehmen")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Filter zurücksetzen" })).toBeNull();
    const nutzer = userEvent.setup();
    await nutzer.selectOptions(screen.getByLabelText("Status"), "exit");
    await nutzer.click(await screen.findByRole("button", { name: "Filter zurücksetzen" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });
});
