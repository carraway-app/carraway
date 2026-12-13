import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ORG_A, organisationDaten, rendereApp, spieleApi, unternehmensKopfDaten } from "../test/hilfen";

describe("Organisation bearbeiten", () => {
  it("zeigt den neuen Sektor im Kopf der Unternehmensakte sofort nach dem Speichern (#732)", async () => {
    let sektor = "Energie";
    const api = spieleApi({
      [`/api/v1/companies/${ORG_A}`]: () => ({ koerper: { ...unternehmensKopfDaten, sektor } }),
      [`/api/v1/organisationen/${ORG_A}`]: () => ({ koerper: { ...organisationDaten, sektor } }),
      [`PATCH /api/v1/organizations/${ORG_A}`]: () => {
        sektor = "Medizintechnik";
        return { koerper: { ...organisationDaten, sektor } };
      },
    });
    rendereApp(`/companies/${ORG_A}`);
    const kopf = (await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).closest("header") ?? document.body;
    expect(within(kopf).queryByText(/Medizintechnik/)).toBeNull();
    fireEvent.click(within(kopf).getByRole("button", { name: "Weitere Aktionen" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Organisation bearbeiten" }));
    const feld = await screen.findByLabelText("Sektor");
    await userEvent.setup().clear(feld);
    await userEvent.setup().type(feld, "Medizintechnik");
    fireEvent.click(screen.getByRole("button", { name: "Änderungen speichern" }));
    await waitFor(() => expect(api.anfragen("PATCH", `/api/v1/organizations/${ORG_A}`)).toHaveLength(1));
    await waitFor(() => expect(within(kopf).getByText(/Medizintechnik/)).toBeTruthy());
  });
});
