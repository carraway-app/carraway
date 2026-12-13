import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ORG_A, ORG_B, dealDetailDaten, crmFelderDaten, organisationDaten, rendereApp, spieleApi } from "../test/hilfen";

const kontaktOrg = { ...organisationDaten, email: "info@alpha.example", telefon: "+49 40 123456", linkedin: "https://www.linkedin.com/company/alpha-beispiel", website: "https://alpha.example" };
const dealFelder = [
  ...crmFelderDaten.deal,
  ...[
    ["unternehmenEmail", "E-Mail des Unternehmens", "email"],
    ["unternehmenTelefon", "Telefon des Unternehmens", "telefon"],
    ["unternehmenWebsite", "Website des Unternehmens", "url"],
  ].map(([schluessel, name, typ]) => ({ schluessel, name, typ, system: true, schreibbar: false, optionen: {}, operatoren: [], sortierbar: true })),
];
const dealZeile = { id: "d1", titel: "Alpha, Wachstum", unternehmen: ORG_A, phase: "anfrage", status: "offen", ticket: "2450000.00", quelle: "Empfehlung", betreuung: "Anna Berger", aktualisiertAm: "2026-09-29", unternehmenEmail: "info@alpha.example", unternehmenTelefon: "+49 40 123456", unternehmenWebsite: "https://alpha.example" };
const bezuege = { [`organisation:${ORG_A}`]: "Alpha Energie" };
const anna = { id: "p1", vorname: "Anna", nachname: "Berger", email: "anna@alpha.example", telefon: "+49 40 111", linkedin: null };
const bea = { id: "p2", vorname: "Bea", nachname: "von der Musterwiese", email: null, telefon: "+49 40 222", linkedin: null };
const beschaeftigung = { funktion: null, von: null, bis: null, haupt: false };

describe("Schnellaktionen überall", () => {
  it("Unternehmen: Kopfzeile mit Telefon und LinkedIn, Mail als Knopf, Website in der Metazeile", async () => {
    spieleApi({ [`/api/v1/organisationen/${ORG_A}`]: { koerper: kontaktOrg } });
    // Eine Firma: Unternehmensakte, Attribute in den Stammdaten (Entscheidung 529).
    rendereApp(`/companies/${ORG_A}?tab=stammdaten`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    const kopf = screen.getByRole("heading", { level: 1 }).closest("header") ?? document.body;
    expect(within(kopf).getByRole("link", { name: "Anrufen: Alpha Energie" }).getAttribute("href")).toBe("tel:+49401234 56".replace(" ", ""));
    expect(within(kopf).getByRole("link", { name: "LinkedIn: Alpha Energie" })).toBeTruthy();
    fireEvent.click(within(kopf).getByRole("button", { name: "Weitere Aktionen" }));
    expect((await screen.findByRole("menuitem", { name: "E-Mail schreiben" })).getAttribute("href")).toBe("mailto:info@alpha.example");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    // und in den Attributen das ganze Set
    const attribute = (await screen.findAllByRole("region", { name: "Attribute" })).at(-1)!;
    expect(within(attribute).getByRole("link", { name: "E-Mail an Alpha Energie" })).toBeTruthy();
  });

  it("Kontakt: Kopfzeile mit Telefon und LinkedIn", async () => {
    spieleApi({
      "/api/v1/personen/p1": {
        koerper: { id: "p1", vorname: "Anna", nachname: "Berger", email: "anna@alpha.example", funktion: "CFO", telefon: "+49 40 111", linkedin: "https://www.linkedin.com/in/anna-berger-beispiel", organisationId: ORG_A, zusammengefuehrtIn: null, organisation: { id: ORG_A, name: "Alpha Energie" }, rollen: [], letzteAktivitaet: null },
      },
    });
    rendereApp("/people/p1");
    await screen.findByRole("heading", { level: 1, name: "Anna Berger" });
    const kopf = screen.getByRole("heading", { level: 1 }).closest("header") ?? document.body;
    expect(within(kopf).getByRole("link", { name: "Anrufen: Anna Berger" })).toBeTruthy();
    expect(within(kopf).getByRole("link", { name: "LinkedIn: Anna Berger" })).toBeTruthy();
  });

  it("Deals: Zeilen der Tabelle zeigen Mail, Telefon und Website des Unternehmens", async () => {
    spieleApi({
      "/api/v1/crm/objekte/deal/felder": { koerper: { daten: dealFelder } },
      "POST /api/v1/crm/objekte/deal/abfrage": { koerper: { daten: [dealZeile], gesamt: 1, limit: 100, offset: 0, bezuege } },
    });
    rendereApp("/dealflow?layout=list");
    const grid = await screen.findByRole("grid", { name: "Deals in der Pipeline" });
    expect(await within(grid).findByRole("link", { name: "E-Mail an Alpha Energie" })).toBeTruthy();
    expect(within(grid).getByRole("link", { name: "Anrufen: Alpha Energie" })).toBeTruthy();
    expect(within(grid).getByRole("link", { name: "Website: Alpha Energie" })).toBeTruthy();
  });

  it("Deals: Schnellaktionen stehen im Detailkopf", async () => {
    spieleApi({
      "/api/v1/deals/d1": { koerper: { ...dealDetailDaten, organisation: { id: ORG_A, name: "Alpha Energie", email: "info@alpha.example", telefon: "+49 40 123456", website: null, linkedin: null } } },
      "/api/v1/crm/objekte/deal/felder": { koerper: { daten: dealFelder } },
      "POST /api/v1/crm/objekte/deal/board": {
        koerper: { spalten: [{ wert: "anfrage", anzahl: 1, summe: "2450000.00", karten: [dealZeile] }], bezuege },
      },
    });
    rendereApp("/dealflow");
    const board = await screen.findByRole("region", { name: "Deals nach Phase" });
    expect(within(board).queryByRole("link", { name: "E-Mail an Alpha Energie" })).toBeNull();
    await userEvent.setup().click(within(board).getByRole("link", { name: "Alpha, Wachstum" }));
    expect(await screen.findByRole("link", { name: "E-Mail an Alpha Energie" })).toBeTruthy();
  });

  it.each([
    { pfad: "/people/p1", person: true, erster: "Alpha Energie", zweiter: "Beta Anlagen und Forschung" },
    { pfad: `/organizations/${ORG_A}`, person: false, erster: "Anna Berger", zweiter: "Bea von der Musterwiese" },
    { pfad: "/deals/d1?tab=contacts", person: false, erster: "Anna Berger", zweiter: "Bea von der Musterwiese" },
  ])("hält die Telefonaktion bei $pfad in derselben Rasterposition", async ({ pfad, person, erster, zweiter }) => {
    const beta = { id: ORG_B, name: "Beta Anlagen und Forschung", email: null, telefon: "+49 40 444", website: "https://beta.example", linkedin: null };
    spieleApi({
      [`/api/v1/organisationen/${ORG_A}`]: { koerper: { ...organisationDaten, personen: [], rollen: [] } },
      "/api/v1/personen/p1": { koerper: { ...anna, organisationId: ORG_A, zusammengefuehrtIn: null, organisation: kontaktOrg, rollen: [], letzteAktivitaet: null } },
      "/api/v1/crm/beschaeftigungen": { koerper: { daten: [
        { ...beschaeftigung, id: "b1", person: anna, organisation: kontaktOrg },
        { ...beschaeftigung, id: "b2", person: person ? anna : bea, organisation: person ? beta : kontaktOrg },
      ] } },
      "/api/v1/crm/deals/d1/kontakte": {
        koerper: { daten: [anna, bea].map((kontakt) => ({ ...kontakt, personId: kontakt.id, rolle: "Beratung", funktion: null })) },
      },
    });
    rendereApp(pfad);
    const tabelle = (await screen.findByRole("columnheader", { name: "Schnellaktionen" })).closest("table")!;
    const ersteGruppe = await within(tabelle).findByRole("group", { name: `Schnellaktionen: ${erster}` });
    const zweiteGruppe = within(tabelle).getByRole("group", { name: `Schnellaktionen: ${zweiter}` });
    expect(within(tabelle).getByRole("link", { name: erster }).closest("td")?.nextElementSibling).toBe(ersteGruppe.closest("td"));
    expect(within(tabelle).getByRole("link", { name: zweiter }).closest("td")?.nextElementSibling).toBe(zweiteGruppe.closest("td"));
    expect(ersteGruppe.children[0]).toBe(within(ersteGruppe).getByRole("link", { name: `E-Mail an ${erster}` }));
    expect(within(zweiteGruppe).queryByRole("link", { name: `E-Mail an ${zweiter}` })).toBeNull();
    expect(zweiteGruppe.children[0]?.getAttribute("aria-hidden")).toBe("true");
    expect(zweiteGruppe.children[1]?.getAttribute("aria-hidden")).toBe("true");
    expect(ersteGruppe.children[2]).toBe(within(ersteGruppe).getByRole("link", { name: `Anrufen: ${erster}` }));
    expect(zweiteGruppe.children[2]).toBe(within(zweiteGruppe).getByRole("link", { name: `Anrufen: ${zweiter}` }));
  });

  it("Befehlsleiste: Treffer tragen Schnellaktionen neben dem Eintrag (nicht darin), die Pfeiltasten bleiben bei den Treffern", async () => {
    spieleApi({
      "/api/v1/suche": {
        koerper: {
          q: "alp",
          organisationen: [{ id: ORG_A, name: "Alpha Energie", art: "unternehmen", ort: "Hamburg", email: "info@alpha.example", telefon: "+49 40 123456", website: null, linkedin: null, score: 1 }],
          personen: [{ id: "p1", vorname: "Anna", nachname: "Berger", email: "anna@alpha.example", telefon: null, linkedin: null, organisation: { id: ORG_A, name: "Alpha Energie" }, score: 1 }],
          deals: [{ id: "d1", titel: "Alpha, Wachstum", phase: "anfrage", status: "offen", organisation: { id: ORG_A, name: "Alpha Energie", email: "info@alpha.example", telefon: null, website: null, linkedin: null }, score: 1 }],
          dokumente: [],
        },
      },
    });
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    await screen.findByRole("grid", { name: "Unternehmen" });
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Suche" });
    await nutzer.type(within(dialog).getByLabelText("Suchbegriff"), "alp");
    const treffer = await within(dialog).findByRole("button", { name: /^Alpha Energie/ });
    const zeile = treffer.closest("li")!;
    expect(within(zeile).getByRole("link", { name: "E-Mail an Alpha Energie" }).getAttribute("href")).toBe("mailto:info@alpha.example");
    expect(within(zeile).getByRole("link", { name: "Anrufen: Alpha Energie" })).toBeTruthy();
    // Aktionen sind Geschwister des Eintrags, kein Knopf steckt in einem Knopf
    expect(treffer.querySelector("a, button")).toBeNull();
    expect(within(dialog).getByRole("link", { name: "E-Mail an Anna Berger" })).toBeTruthy();
    // Deals bieten die Wege des Unternehmens an
    expect(within(dialog.querySelector('li:has(button[class*="knopf"]:not(:empty)) ') ?? dialog).getAllByRole("link", { name: "E-Mail an Alpha Energie" }).length).toBeGreaterThan(0);
    // Pfeil nach unten geht von Treffer zu Treffer, nicht auf die Schnellaktion
    treffer.focus();
    await nutzer.keyboard("{ArrowDown}");
    expect(document.activeElement?.className).toContain("app-auswahlliste__knopf");
  });
});
