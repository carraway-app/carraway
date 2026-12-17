import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Beschaeftigung } from "../../api/crm";
import { ORG_A, ORG_B, alsRolle, organisationDaten, rendereApp, spieleApi } from "../../test/hilfen";
import { baueVerbindungen } from "./verbindungenLogik";

const eva = { id: "p1", vorname: "Eva", nachname: "Muster", email: "eva@example.org", telefon: "+49 40 1", linkedin: null };
const orgDaten = { id: ORG_A, name: "Alpha Energie", email: null, telefon: null, website: null, linkedin: null };
const b = (id: string, extra: Partial<Beschaeftigung> = {}): Beschaeftigung => ({ id, funktion: "Geschäftsführung", von: "2020-01-01", bis: null, haupt: true, person: eva, organisation: orgDaten, ...extra });

describe("baueVerbindungen", () => {
  it("führt Beschäftigungen, Rollen und die ältere Personenliste zu einer Zeile je Person und Unternehmen zusammen", () => {
    const rollen = [
      { id: "r1", rolle: "gruender", von: null, bis: null, person: { id: "p1", vorname: "Eva", nachname: "Muster" } },
      { id: "r2", rolle: "berater", von: null, bis: null, person: { id: "p2", vorname: "Max", nachname: "Nur-Rolle" } },
    ];
    const alt = [
      { id: "p1", vorname: "Eva", nachname: "Muster", email: "eva@example.org", funktion: "Geschäftsführung" },
      { id: "p3", vorname: "Uli", nachname: "Alt", email: "uli@example.org", funktion: "Leitung" },
    ];
    const zeilen = baueVerbindungen("organisation", [b("b1"), b("b2", { haupt: false, bis: "2019-01-01", von: "2018-01-01" })], rollen, alt);
    // Eva zweimal (zwei Beschäftigungen), die Rolle hängt nur an der ersten Zeile; Max nur mit Rolle; Uli nur aus der älteren Liste
    expect(zeilen.map((z) => [z.gegenId, z.beschaeftigungId, z.rollen.length])).toEqual([
      ["p1", "b1", 1],
      ["p1", "b2", 0],
      ["p2", null, 1],
      ["p3", null, 0],
    ]);
    expect(zeilen[3]).toMatchObject({ name: "Uli Alt", email: "uli@example.org", funktion: "Leitung" });
  });

  it("auf der Seite des Kontakts stehen die Unternehmen, Rollen werden über das Unternehmen zugeordnet", () => {
    const rollen = [{ id: "r1", rolle: "co_investor", von: null, bis: null, organisation: { id: ORG_B, name: "Beta Medizin" } }];
    const zeilen = baueVerbindungen("person", [b("b1", { organisation: { ...orgDaten, website: "https://alpha.example" } })], rollen);
    expect(zeilen.map((z) => [z.name, z.beschaeftigungId, z.rollen.length, z.website])).toEqual([
      ["Alpha Energie", "b1", 0, "https://alpha.example"],
      ["Beta Medizin", null, 1, null],
    ]);
  });
});

describe("Verbindungen: Zeilenaktionen", () => {
  const seite = {
    [`/api/v1/organisationen/${ORG_A}`]: { koerper: { ...organisationDaten, rollen: [{ id: "r1", rolle: "gruender", von: "2020-01-01", bis: null, person: { id: "p1", vorname: "Eva", nachname: "Muster" } }] } },
    "/api/v1/crm/beschaeftigungen": { koerper: { daten: [b("b1")] } },
  };

  it("öffnet das Menü der festen Aktionsspalte außerhalb der scrollenden Tabelle", async () => {
    spieleApi(seite);
    rendereApp(`/organizations/${ORG_A}`);
    const nutzer = userEvent.setup();
    const tabelle = await screen.findByRole("region", { name: "Kontakte des Unternehmens" });
    const ausloeser = await within(tabelle).findByRole("button", { name: "Weitere Aktionen" });
    Object.defineProperties(tabelle, { clientWidth: { value: 320 }, scrollWidth: { value: 640 } });
    tabelle.scrollLeft = 80;
    fireEvent.scroll(tabelle);
    expect(ausloeser.closest("td")?.classList.contains("cw-tabelle__aktion")).toBe(true);
    expect(ausloeser.classList.contains("cw-button--sekundaer")).toBe(true);

    ausloeser.focus();
    await nutzer.keyboard("{ArrowDown}");
    const menue = screen.getByRole("menu", { name: "Weitere Aktionen" });
    expect(menue.parentElement).toBe(document.body);
    expect(tabelle.contains(menue)).toBe(false);
    expect(document.activeElement).toBe(within(menue).getByRole("menuitem", { name: "Funktion und Zeitraum ändern" }));
    await nutzer.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(ausloeser);

    await nutzer.keyboard("{Enter}");
    expect(screen.getByRole("menu", { name: "Weitere Aktionen" })).toBeTruthy();
    tabelle.scrollLeft = 100;
    fireEvent.scroll(tabelle);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("ändert Funktion und Zeitraum einer Beschäftigung", async () => {
    const api = spieleApi({ ...seite, "PATCH /api/v1/crm/beschaeftigungen/b1": { koerper: { id: "b1" } } });
    rendereApp(`/organizations/${ORG_A}`);
    const nutzer = userEvent.setup();
    const tabelle = await screen.findByRole("region", { name: "Kontakte des Unternehmens" });
    await within(tabelle).findByText("Eva Muster");
    expect(within(tabelle).getByText("Hauptunternehmen")).toBeTruthy();
    await nutzer.click(await within(tabelle).findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Funktion und Zeitraum ändern" }));
    const dialog = await screen.findByRole("dialog", { name: "Funktion und Zeitraum: Eva Muster" });
    const funktion = within(dialog).getByLabelText("Funktion");
    await nutzer.clear(funktion);
    await nutzer.type(funktion, "Beirat");
    await nutzer.type(within(dialog).getByLabelText("Bis (optional)"), "2026-06-30");
    await nutzer.click(within(dialog).getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(api.anfragen("PATCH", "/api/v1/crm/beschaeftigungen/b1")).toHaveLength(1));
    expect(api.anfragen("PATCH", "/api/v1/crm/beschaeftigungen/b1")[0]!.koerper).toEqual({ funktion: "Beirat", von: "2020-01-01", bis: "2026-06-30", haupt: true });
  });

  it("löst eine Verknüpfung erst nach Bestätigung", async () => {
    const api = spieleApi({ ...seite, "DELETE /api/v1/crm/beschaeftigungen/b1": { status: 204, koerper: null } });
    rendereApp(`/organizations/${ORG_A}`);
    const nutzer = userEvent.setup();
    const tabelle = await screen.findByRole("region", { name: "Kontakte des Unternehmens" });
    await within(tabelle).findByText("Eva Muster");
    await nutzer.click(await within(tabelle).findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Verknüpfung lösen" }));
    expect(api.anfragen("DELETE", "/api/v1/crm/beschaeftigungen/b1")).toHaveLength(0);
    const dialog = await screen.findByRole("dialog", { name: "Verknüpfung mit Eva Muster lösen" });
    await nutzer.click(within(dialog).getByRole("button", { name: "Verknüpfung lösen" }));
    await waitFor(() => expect(api.anfragen("DELETE", "/api/v1/crm/beschaeftigungen/b1")).toHaveLength(1));
  });

  it("Betrachter sehen die Tabelle ohne Verknüpfen, Etiketten ohne Entfernen und keine Zeilenmenüs", async () => {
    spieleApi({
      ...seite,
      "/api/v1/me": alsRolle("betrachter"),
    });
    rendereApp(`/organizations/${ORG_A}`);
    const tabelle = await screen.findByRole("region", { name: "Kontakte des Unternehmens" });
    await within(tabelle).findByText("Eva Muster");
    expect(within(tabelle).getByText("Gründung")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kontakt verknüpfen" })).toBeNull();
    expect(within(tabelle).queryByRole("button", { name: /Rolle entfernen/ })).toBeNull();
    expect(within(tabelle).queryByRole("button", { name: "Weitere Aktionen" })).toBeNull();
  });

  it("legt bei einem Fehler der Rolle die Beschäftigung nicht ein zweites Mal an, wenn man erneut sendet", async () => {
    let rollenVersuche = 0;
    const api = spieleApi({
      ...seite,
      "/api/v1/suche": { koerper: { q: "max", organisationen: [], personen: [{ id: "p9", vorname: "Max", nachname: "Neu", email: null, telefon: null, linkedin: null, organisation: null, score: 1 }], deals: [] } },
      "POST /api/v1/crm/beschaeftigungen": { status: 201, koerper: { id: "b9" } },
      "POST /api/v1/kontaktrollen": () => {
        rollenVersuche++;
        return rollenVersuche === 1 ? { status: 409, koerper: { error: { code: "ROLLE_BEREITS_VORHANDEN", message: "x" } } } : { status: 201, koerper: { id: "r9" } };
      },
    });
    rendereApp(`/organizations/${ORG_A}`);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Kontakt verknüpfen" }));
    const dialog = await screen.findByRole("dialog", { name: "Kontakt verknüpfen" });
    await nutzer.type(within(dialog).getByRole("combobox", { name: "Kontakt suchen" }), "max");
    await nutzer.click(await within(dialog).findByRole("option", { name: /^Max Neu/ }));
    await nutzer.selectOptions(within(dialog).getByLabelText("Rolle (optional)"), "berater");
    await nutzer.click(within(dialog).getByRole("button", { name: "Verknüpfen" }));
    await within(dialog).findByRole("alert");
    await nutzer.click(within(dialog).getByRole("button", { name: "Verknüpfen" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Kontakt verknüpfen" })).toBeNull());
    expect(api.anfragen("POST", "/api/v1/crm/beschaeftigungen")).toHaveLength(1);
    expect(api.anfragen("POST", "/api/v1/kontaktrollen")).toHaveLength(2);
  });
  it("zählt Personen statt Beschäftigungszeilen und hält die Historie erreichbar", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T09:00:00Z"));
    try {
      const vergangen = { ...eva, id: "p2", vorname: "Max", nachname: "Ehemalig" };
      const geplant = { ...eva, id: "p3", vorname: "Lea", nachname: "Geplant" };
      spieleApi({
        ...seite,
        "/api/v1/crm/beschaeftigungen": { koerper: { daten: [
          b("b1", { bis: "2026-12-17" }),
          b("b2", { haupt: false, von: "2026-01-01", bis: "2026-12-31" }),
          b("b3", { haupt: false, von: "2018-01-01", bis: "2019-01-01" }),
          b("b4", { haupt: false, person: vergangen, bis: "2026-12-16" }),
          b("b5", { haupt: false, person: geplant, von: "2027-01-01" }),
        ] } },
      });
      rendereApp(`/organizations/${ORG_A}`);
      expect(await screen.findByText("1 aktuell · 1 ehemalig")).toBeTruthy();
      const tabelle = within(screen.getByRole("region", { name: "Kontakte des Unternehmens" }));
      expect(tabelle.getByText("Laufende Beschäftigungen")).toBeTruthy();
      expect(tabelle.getByText("Beendete Beschäftigungen")).toBeTruthy();
      expect(tabelle.getByText("Geplante Beschäftigungen")).toBeTruthy();
      expect(tabelle.getAllByRole("link", { name: "Eva Muster" })).toHaveLength(3);
      expect(tabelle.getByRole("link", { name: "Max Ehemalig" })).toBeTruthy();
      expect(tabelle.getByRole("link", { name: "Lea Geplant" })).toBeTruthy();
      expect(screen.getByRole("tab", { name: /Kontakte.*1/ })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("weist beim erneuten Verknüpfen auf die bestehende Verbindung hin, lässt sie öffnen und erlaubt trotzdem eine weitere", async () => {
    const api = spieleApi({
      ...seite,
      "/api/v1/suche": { koerper: { q: "eva", organisationen: [], personen: [{ id: "p1", vorname: "Eva", nachname: "Muster", email: null, telefon: null, linkedin: null, organisation: null, score: 1 }], deals: [] } },
      "POST /api/v1/crm/beschaeftigungen": { status: 201, koerper: { id: "b9" } },
    });
    rendereApp(`/organizations/${ORG_A}`);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Kontakt verknüpfen" }));
    const dialog = await screen.findByRole("dialog", { name: "Kontakt verknüpfen" });
    expect(within(dialog).queryByText(/Diese Verbindung besteht bereits/)).toBeNull();
    await nutzer.type(within(dialog).getByRole("combobox", { name: "Kontakt suchen" }), "eva");
    await nutzer.click(await within(dialog).findByRole("option", { name: /^Eva Muster/ }));
    expect(await within(dialog).findByText(/Diese Verbindung besteht bereits/)).toBeTruthy();
    expect(within(dialog).getAllByText(/Geschäftsführung/).length).toBeGreaterThan(0);
    expect(within(dialog).getByRole("button", { name: "Bestehende Verbindung öffnen" }).className).toBe("cw-button");
    expect(within(dialog).queryByRole("button", { name: "Verknüpfen" })).toBeNull();
    await nutzer.click(within(dialog).getByRole("button", { name: "Weiteren Zeitraum anlegen" }));
    const von = within(dialog).getByLabelText("Seit (optional)");
    const bis = within(dialog).getByLabelText("Bis (optional)");
    fireEvent.change(von, { target: { value: "2018-01-01" } });
    fireEvent.change(bis, { target: { value: "2020-01-01" } });
    expect(within(dialog).getByText(/Der neue Zeitraum überschneidet sich/)).toBeTruthy();
    fireEvent.change(bis, { target: { value: "2019-12-31" } });
    expect(within(dialog).queryByText(/Der neue Zeitraum überschneidet sich/)).toBeNull();
    await nutzer.click(within(dialog).getByRole("button", { name: "Zeitraum anlegen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/crm/beschaeftigungen")).toHaveLength(1));
    expect(api.anfragen("POST", "/api/v1/crm/beschaeftigungen")[0]?.koerper).toMatchObject({ personId: "p1", organisationId: ORG_A, von: "2018-01-01", bis: "2019-12-31" });
  });

  it("„Bestehende Verbindung öffnen“ wechselt zur Bearbeitung der vorhandenen Beschäftigung", async () => {
    const api = spieleApi({
      ...seite,
      "/api/v1/suche": { koerper: { q: "eva", organisationen: [], personen: [{ id: "p1", vorname: "Eva", nachname: "Muster", email: null, telefon: null, linkedin: null, organisation: null, score: 1 }], deals: [] } },
      "PATCH /api/v1/crm/beschaeftigungen/b1": { koerper: { id: "b1" } },
    });
    rendereApp(`/organizations/${ORG_A}`);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Kontakt verknüpfen" }));
    const dialog = await screen.findByRole("dialog", { name: "Kontakt verknüpfen" });
    await nutzer.type(within(dialog).getByRole("combobox", { name: "Kontakt suchen" }), "eva");
    await nutzer.click(await within(dialog).findByRole("option", { name: /^Eva Muster/ }));
    await nutzer.click(await within(dialog).findByRole("button", { name: "Bestehende Verbindung öffnen" }));
    const bearbeiten = within(await screen.findByRole("dialog", { name: "Funktion und Zeitraum: Eva Muster" }));
    const funktion = bearbeiten.getByLabelText("Funktion");
    await nutzer.clear(funktion);
    await nutzer.type(funktion, "Projektleitung");
    await nutzer.click(bearbeiten.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(api.anfragen("PATCH", "/api/v1/crm/beschaeftigungen/b1")[0]?.koerper).toMatchObject({ funktion: "Projektleitung" }));
    expect(api.anfragen("POST", "/api/v1/crm/beschaeftigungen")).toHaveLength(0);
  });
});
