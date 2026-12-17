import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BET_ID, FONDS_ID, ORG_A, alsRolle, beteiligungDaten, organisationDaten, rendereApp, spieleApi } from "../test/hilfen";

/** Unternehmensakte: Abschnitte der Firma und der Position, je nach Bereich; der Server setzt dieselbe Matrix durch (API-Test `unternehmensakte`). */

const FONDS_2 = "22222222-2222-4222-8222-222222222222";
const position = { id: BET_ID, fonds: { id: FONDS_ID, name: "Beispielfonds I", kurzname: "BF I", waehrung: "EUR" }, instrument: "wandeldarlehen", status: "aktiv", erstinvestment: "2021-05-31" };
const kopf = (teile: { kontakte?: boolean; beteiligungen?: unknown[] } = {}) => ({
  koerper: { id: ORG_A, name: "Alpha Energie", art: "unternehmen", sektor: "Energie", ort: "Hamburg", website: null, zusammengefuehrtIn: null, kontakte: teile.kontakte ?? true, beteiligungen: teile.beteiligungen ?? [position] },
});
const KOPF = `/api/v1/companies/${ORG_A}`;
const leiste = () => within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ }));

describe("Unternehmensakte", () => {
  it("zeigt die Position und die Abschnitte der Firma in einer Akte", async () => {
    spieleApi({ [KOPF]: kopf() });
    const { router } = rendereApp(`/companies/${ORG_A}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    // Lage der Position zuerst, Kennzahlen der Position im Kopf.
    expect((await screen.findAllByRole("link", { name: /Alpha, Wachstum/ })).length).toBeGreaterThan(0);
    expect(leiste().getByRole("link", { name: /^Runden und Anteile/ })).toBeTruthy();
    const nutzer = userEvent.setup();
    await nutzer.click(leiste().getByRole("link", { name: /^Kontakte und Zusammenarbeit/ }));
    expect(await screen.findByRole("region", { name: "Kontakte des Unternehmens" })).toBeTruthy();
    expect(router.state.location.search).toMatchObject({ tab: "kontakte" });
    expect(router.state.location.href).toContain("tab=contacts");
  });

  it("Runden und Anteile: Runden der Position und Handelsregister an einer Stelle", async () => {
    spieleApi({ [KOPF]: kopf() });
    const nutzer = userEvent.setup();
    rendereApp(`/companies/${ORG_A}?tab=cap-table`);
    const reiter = await screen.findByRole("tablist", { name: "Runden und Anteile" });
    expect(within(reiter).getByRole("tab", { name: /Finanzierungsrunden/ })).toBeTruthy();
    expect(within(reiter).getByRole("tab", { name: /Handelsregister/ })).toBeTruthy();
    await nutzer.click(within(reiter).getByRole("tab", { name: /Handelsregister/ }));
    expect(leiste().getByRole("link", { name: /^Runden und Anteile/ })).toBeTruthy();
  });

  it("ohne Position: Runden der Firma mit Wahl des Fonds (Entscheidung 3), erfassbar ohne Beteiligung", async () => {
    spieleApi({ [KOPF]: kopf({ beteiligungen: [] }) });
    rendereApp(`/companies/${ORG_A}?tab=cap-table`);
    const reiter = await screen.findByRole("tablist", { name: "Runden und Anteile" });
    expect(within(reiter).getByRole("tab", { name: /^Runden/ })).toBeTruthy();
    expect(within(reiter).getByRole("tab", { name: /Handelsregister/ })).toBeTruthy();
    // Ohne Position beginnt die Akte bei den Kontakten.
    expect(leiste().getAllByRole("link")[0]?.textContent).toMatch(/Kontakte und Zusammenarbeit/);
  });

  it("nur Kontakte: keine Abschnitte einer Position und keine Abfrage der Beteiligung", async () => {
    const api = spieleApi({
      [KOPF]: kopf({ beteiligungen: [] }),
      "/api/v1/me": alsRolle("betrachter", { rollen: [], bereiche: ["kontakte"], stufeOhneFonds: "betrachter" }),
    });
    rendereApp(`/companies/${ORG_A}`);
    expect(await screen.findByRole("region", { name: "Kontakte des Unternehmens" })).toBeTruthy();
    expect(leiste().queryByRole("link", { name: /^Wert/ })).toBeNull();
    expect(leiste().queryByRole("link", { name: /^Zahlungen/ })).toBeNull();
    expect(api.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}`)).toHaveLength(0);
  });

  it("nur Portfolio: keine Abschnitte der Kontakte und keine Abfrage der Organisation", async () => {
    const api = spieleApi({
      [KOPF]: kopf({ kontakte: false }),
      "/api/v1/me": alsRolle("betrachter", { bereiche: ["portfolio"] }),
    });
    rendereApp(`/companies/${ORG_A}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    // Die Position ist geladen (Abschnitt „Wert“), der Deal dazu gehört zum Dealflow und ist ohne diesen Bereich kein Link.
    expect(await leiste().findByRole("link", { name: /^Wert/ })).toBeTruthy();
    expect(screen.queryAllByRole("link", { name: /Alpha, Wachstum/ })).toHaveLength(0);
    expect(leiste().queryByRole("link", { name: /^Kontakte und Zusammenarbeit/ })).toBeNull();
    expect(api.anfragen("GET", `/api/v1/organisationen/${ORG_A}`)).toHaveLength(0);
  });

  it("wechselt mit dem Fonds nur die Position; der Abschnitt bleibt", async () => {
    const zweite = { ...position, id: "b2", fonds: { id: FONDS_2, name: "Beispielfonds II", kurzname: "BF II", waehrung: "EUR" }, instrument: "offene_beteiligung" };
    const api = spieleApi({
      [KOPF]: kopf({ beteiligungen: [position, zweite] }),
      "/api/v1/beteiligungen/b2": { koerper: { ...beteiligungDaten, beteiligung: { ...beteiligungDaten.beteiligung, id: "b2", instrument: "offene_beteiligung" }, fonds: zweite.fonds, deal: null } },
    });
    const { router } = rendereApp(`/companies/${ORG_A}?tab=contacts`);
    const wahl = (await screen.findByRole("combobox", { name: "Position im Fonds" })) as HTMLSelectElement;
    expect(wahl.value).toBe(FONDS_ID);
    await userEvent.setup().selectOptions(wahl, FONDS_2);
    await waitFor(() => expect(router.state.location.search).toMatchObject({ fonds: FONDS_2, tab: "kontakte" }));
    expect(router.state.location.href).toContain(`fund=${FONDS_2}`);
    expect(api.anfragen("GET", "/api/v1/beteiligungen/b2").length).toBeGreaterThan(0);
    expect(await screen.findByRole("region", { name: "Kontakte des Unternehmens" })).toBeTruthy();
  });

  describe("frühere Adressen (Weiterleitungstabelle)", () => {
    it("öffnet bei einem Aufgabenlink die markierte Zeile in der Unternehmensakte", async () => {
      const id = "00000000-0000-4000-8000-000000000077";
      spieleApi({
        [KOPF]: kopf(),
        "/api/v1/crm/tasks": { koerper: { daten: [{
          id, titel: "Unterlagen anfordern", notiz: null, faellig: null, erledigtAm: null, zustaendigId: null, zustaendigName: null,
          organisation: { id: ORG_A, name: "Alpha Energie", art: "unternehmen" }, person: null, deal: null,
        }] } },
      });
      const { router } = rendereApp(`/organizations/${ORG_A}?tab=tasks&highlight=${id}`);
      expect((await screen.findByText("Unterlagen anfordern")).closest("li")?.getAttribute("aria-current")).toBe("true");
      expect(router.state.location.pathname).toBe(`/companies/${ORG_A}`);
      expect(router.state.location.search).toMatchObject({ tab: "kontakte", unter: "aufgaben", hervorgehoben: id });
    });

    it("die Beteiligung öffnet die Akte im Fonds der Position, am selben Ort", async () => {
      spieleApi();
      const { router } = rendereApp(`/investments/${BET_ID}?tab=payments&subtab=interest&asOf=2026-06-30`);
      await waitFor(() => expect(router.state.location.pathname).toBe(`/companies/${ORG_A}`));
      expect(router.state.location.search).toMatchObject({ fonds: FONDS_ID, tab: "zahlungen", unter: "zinsen", stichtag: "2026-06-30" });
      expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    });

    it("die frühere ansicht=esg führt in die Kennzahlen", async () => {
      spieleApi();
      const { router } = rendereApp(`/investments/${BET_ID}?view=esg`);
      await waitFor(() => expect(router.state.location.pathname).toBe(`/companies/${ORG_A}`));
      expect(router.state.location.search).toMatchObject({ fonds: FONDS_ID, tab: "kennzahlen", unter: "esg" });
    });

    it("die Organisation einer Firma öffnet die Akte im passenden Abschnitt", async () => {
      spieleApi();
      const { router } = rendereApp(`/organizations/${ORG_A}?tab=register`);
      await waitFor(() => expect(router.state.location.pathname).toBe(`/companies/${ORG_A}`));
      expect(router.state.location.search).toEqual({ tab: "kapitaltabelle", unter: "register" });
      expect(await screen.findByRole("tablist", { name: "Runden und Anteile" })).toBeTruthy();
    });

    it("eine Organisation, die keine Firma ist, bleibt auf ihrer Seite", async () => {
      const ANDERE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      spieleApi({ [`/api/v1/organisationen/${ANDERE}`]: { koerper: { ...organisationDaten, id: ANDERE, name: "Gamma Kapital", art: "investor", beteiligungen: [] } } });
      const { router } = rendereApp(`/organizations/${ANDERE}`);
      expect(await screen.findByRole("heading", { level: 1, name: "Gamma Kapital" })).toBeTruthy();
      expect(router.state.location.pathname).toBe(`/organizations/${ANDERE}`);
    });
  });
});
