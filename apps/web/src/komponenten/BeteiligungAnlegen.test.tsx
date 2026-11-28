import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { de } from "../i18n/de";
import { alsRolle, FONDS_ID, kandidat, NEUE_ORG_ID, ORG_A, rendereApp, spieleApi } from "../test/hilfen";

/** Dialog „Beteiligung anlegen“: Auswahl, Neuanlage ohne Treffer, fehlendes Recht, Dublettenhinweis (Issue #370). Alle Daten sind erfunden. */

const f = de.portfolio.anlage;
const url = `/funds/${FONDS_ID}`;
const pfad = `/api/v1/funds/${FONDS_ID}/investment-companies`;
const NEU = { id: NEUE_ORG_ID, name: "Neuland Technik GmbH", art: "unternehmen", sektor: null, ort: "Kiel", website: null };

async function oeffne() {
  const nutzer = userEvent.setup();
  await nutzer.click(await screen.findByRole("button", { name: f.titel }));
  return { nutzer, dialog: within(screen.getByRole("dialog", { name: f.titel })) };
}

describe("Beteiligung anlegen: Unternehmen", () => {
  it("wählt einen Treffer und zeigt keine Neuanlage an", async () => {
    spieleApi({ [pfad]: { koerper: [{ id: ORG_A, name: "Alpha Energie", city: "Hamburg", investmentId: null }] } });
    rendereApp(url);
    const { nutzer, dialog } = await oeffne();
    await nutzer.type(dialog.getByRole("combobox", { name: f.unternehmen }), "Alpha");
    await nutzer.click(await dialog.findByRole("option", { name: /Alpha Energie/ }));
    expect(await dialog.findByText(de.auswahl.gewaehlt("Alpha Energie"))).toBeTruthy();
    expect(dialog.queryByText(f.keinTreffer)).toBeNull();
  });

  it("erklärt bei Freitext ohne Auswahl, dass gewählt oder angelegt werden muss", async () => {
    spieleApi({ [pfad]: { koerper: [{ id: ORG_A, name: "Alpha Energie", city: null, investmentId: null }] } });
    rendereApp(url);
    const { nutzer, dialog } = await oeffne();
    await nutzer.type(dialog.getByRole("combobox", { name: f.unternehmen }), "Alp");
    expect(await dialog.findByText(f.auswahlHilfe)).toBeTruthy();
    expect((dialog.getByRole("button", { name: f.speichern }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("legt ohne Treffer das Unternehmen mit dem Namen an und wählt es aus", async () => {
    const api = spieleApi({
      [pfad]: { koerper: [] },
      "/api/v1/organisationen/dubletten": { koerper: { daten: [] } },
      "POST /api/v1/organisationen": { status: 201, koerper: NEU },
    });
    rendereApp(url);
    const { nutzer, dialog } = await oeffne();
    await nutzer.type(dialog.getByRole("combobox", { name: f.unternehmen }), NEU.name);
    await nutzer.click(await dialog.findByRole("button", { name: de.auswahl.anlegen(NEU.name) }));

    const anlage = within(await screen.findByRole("dialog", { name: de.organisationForm.titelNeu }));
    expect((anlage.getByLabelText(de.organisationForm.name) as HTMLInputElement).value).toBe(NEU.name);
    await nutzer.type(anlage.getByLabelText(de.organisationForm.ort), "Kiel");
    await nutzer.click(anlage.getByRole("button", { name: de.organisationForm.anlegen }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/organisationen")).toHaveLength(1));
    expect(api.anfragen("POST", "/api/v1/organisationen")[0]?.koerper).toMatchObject({ name: NEU.name, art: "unternehmen", ort: "Kiel" });

    const zurueck = within(await screen.findByRole("dialog", { name: f.titel }));
    expect((zurueck.getByRole("combobox", { name: f.unternehmen }) as HTMLInputElement).value).toBe(NEU.name);
    expect(await zurueck.findByText(de.auswahl.gewaehlt(NEU.name))).toBeTruthy();
  });

  it("bietet ohne Recht zum Anlegen von Unternehmen nur einen Hinweis", async () => {
    spieleApi({
      "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"], bereicheJeFonds: { [FONDS_ID]: { portfolio: "bearbeiter" } } }),
      [pfad]: { koerper: [] },
    });
    rendereApp(url);
    const { nutzer, dialog } = await oeffne();
    await nutzer.type(dialog.getByRole("combobox", { name: f.unternehmen }), NEU.name);
    expect(await dialog.findByText(f.keinRecht)).toBeTruthy();
    expect(dialog.queryByRole("button", { name: de.auswahl.anlegen(NEU.name) })).toBeNull();
  });

  it("zeigt vor dem Anlegen ähnliche vorhandene Namen", async () => {
    spieleApi({
      [pfad]: { koerper: [] },
      "/api/v1/organisationen/dubletten": { koerper: { daten: [kandidat] } },
    });
    rendereApp(url);
    const { nutzer, dialog } = await oeffne();
    await nutzer.type(dialog.getByRole("combobox", { name: f.unternehmen }), "Alpha Energie GmbH");
    await nutzer.click(await dialog.findByRole("button", { name: de.auswahl.anlegen("Alpha Energie GmbH") }));
    const anlage = within(await screen.findByRole("dialog", { name: de.organisationForm.titelNeu }));
    expect(await anlage.findByText(de.dubletten.titel)).toBeTruthy();
    expect(anlage.getByRole("link", { name: "Alpha Energie" })).toBeTruthy();
  });
});
