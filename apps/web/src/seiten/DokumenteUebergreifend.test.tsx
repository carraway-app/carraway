import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { alsRolle, FONDS_ID, rendereApp, spieleApi } from "../test/hilfen";

/** Dokumente über alle Fonds (Entscheidung 535): Liste mit Filtern Ziel, Fonds und Art in der Adresse; die Filter gehen an die API. Alle Daten sind erfunden. */

const zeile = {
  id: "d1",
  dateiname: "Gesellschaftsvertrag.pdf",
  klassifikation: "vertrag",
  vertraulich: false,
  groesse: 120_000,
  textStatus: "fertig",
  status: "aktiv",
  hochgeladenAm: "2026-05-04T09:00:00.000Z",
  hochgeladenVonName: "Test Person",
  verknuepfungen: [{ typ: "beteiligung", id: "b1", name: "Alpha GmbH" }],
};

afterEach(() => localStorage.removeItem("carraway.sprache"));

describe("Dokumente über alle Fonds", () => {
  it("listet Dokumente mit Ziel und filtert über die Adresse nach Ziel, Fonds und Art", async () => {
    const api = spieleApi({ "/api/v1/documents": { koerper: { daten: [zeile] } } });
    const { router } = rendereApp("/documents");
    expect(await screen.findByRole("heading", { level: 1, name: "Dokumente" })).toBeTruthy();
    const tabelle = within(await screen.findByRole("table", { name: "Dokumente aller Fonds" }));
    expect(tabelle.getByRole("link", { name: "Gesellschaftsvertrag.pdf" }).getAttribute("href")).toBe("/documents/d1");
    expect(tabelle.getByText("Beteiligung: Alpha GmbH")).toBeTruthy();
    const nutzer = userEvent.setup();
    await nutzer.selectOptions(screen.getByLabelText("Ziel"), "beteiligung");
    await nutzer.selectOptions(screen.getByLabelText("Fonds"), FONDS_ID);
    await nutzer.selectOptions(screen.getByLabelText("Art"), "vertrag");
    await waitFor(() => expect(router.state.location.search).toEqual({ typ: "beteiligung", fondsId: FONDS_ID, art: "vertrag" }));
    expect(router.state.location.href).toContain(`fundId=${FONDS_ID}`);
    await waitFor(() => {
      const letzte = api.anfragen("GET", "/api/v1/documents").at(-1)!.query;
      expect([letzte.get("zielTyp"), letzte.get("fondsId"), letzte.get("klassifikation")]).toEqual(["beteiligung", FONDS_ID, "vertrag"]);
    });
  });

  it("ist auf Englisch vollständig und die Seitenleiste führt unter „Alle Fonds“ hierher", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi({ "/api/v1/documents": { koerper: { daten: [] } } });
    rendereApp("/documents?type=deal");
    expect(await screen.findByRole("heading", { level: 1, name: "Documents" })).toBeTruthy();
    // Ein Filter ist gesetzt: eigener Satz mit Zurücksetzen.
    expect(await screen.findByText("No matches")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset filters" })).toBeTruthy();
    const leiste = within(screen.getByRole("navigation", { name: "Main navigation" }));
    expect(leiste.getByRole("link", { name: "Documents" }).getAttribute("aria-current")).toBe("page");
  });

  it("ohne Bereich Dokumente führt die Adresse auf Heute", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["kontakte"], bereicheJeFonds: { [FONDS_ID]: { kontakte: "bearbeiter" } } }) });
    const { router } = rendereApp("/documents");
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
  });
});
