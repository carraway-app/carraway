import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { alsRolle, FONDS_ID, ICH_ID, fehler, rendereApp, spieleApi, umgebungAlsApi, umgebungDaten } from "../test/hilfen";
import { de } from "../i18n/de";
import { feldpruefungTexte } from "../i18n/feldpruefung";
import { en } from "../i18n/en";

/** Karte im Inhalt eines Bereichs: Der Inhaltsbereich selbst trägt als Region den Namen des Eintrags und wird hier übergangen. */
const karteInnen = (name: string) =>
  waitFor(() => {
    const karte = screen.queryAllByRole("region", { name }).find((r) => !r.classList.contains("app-bereich"));
    if (!karte) throw new Error(`Karte ${name} fehlt`);
    return karte;
  });

const BERTA = "77777777-7777-4777-8777-777777777777";
const SCHLUESSEL_ID = "66666666-6666-4666-8666-666666666666";

const person = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  email: `${name.split(" ")[0]!.toLowerCase()}@beispiel.example`,
  aktiv: true,
  technisch: false,
  globalVerwalter: false,
  zweiFaktorAktiv: true,
  passwortAendern: false,
  rollen: [],
  ...extra,
});
const benutzer = { daten: [person(ICH_ID, "Vera Beispiel", { globalVerwalter: true }), person(BERTA, "Berta Beispiel", { passwortAendern: true, zweiFaktorAktiv: false }), person("t1", "API: Export", { technisch: true })] };
const schluesselZeile = (extra: Record<string, unknown> = {}) => ({
  id: SCHLUESSEL_ID,
  name: "Berichtsexport",
  benutzerId: "t1",
  vorschau: "cwk_ab12cd",
  scopes: [{ fondsId: FONDS_ID, recht: "lesen" }],
  ablauf: "2027-02-01T00:00:00.000Z",
  erstelltAm: "2026-11-01T00:00:00.000Z",
  zuletztGenutzt: null,
  widerrufenAm: null,
  status: "aktiv",
  ...extra,
});
const sperre = (extra: Record<string, unknown> = {}) => ({ fondsId: FONDS_ID, gesperrtBis: "2026-06-30", gesetztVon: ICH_ID, gesetztVonName: "Vera Beispiel", gesetztAm: "2026-07-05T08:00:00.000Z", grund: "Quartal abgeschlossen", ...extra });

const wirksameRechte = {
  areas: ["finance", "contacts"],
  funds: [{ id: FONDS_ID, name: "Beispielfonds I" }],
  groups: [{
    id: "g1", name: "Finanzkreis", level: "editor", open: true, areasPerFund: false, funds: {},
    roles: [{ id: "r1", name: "Finanzsicht", areas: { finance: "viewer" } }],
  }],
  people: [{
    id: BERTA, name: "Berta Beispiel", email: "berta@example.test", active: true, globalAdmin: false,
    groupIds: ["g1"], direct: {}, funds: { [FONDS_ID]: { finance: "viewer" } }, withoutFund: { contacts: "editor" },
  }],
};

const vorschauBestaetigen = async (nutzer: ReturnType<typeof userEvent.setup>) => {
  const dialog = within(await screen.findByRole("dialog", { name: de.verwaltung.wirksam.vorschau }));
  await nutzer.click(await dialog.findByRole("button", { name: /^(Änderung speichern|Endgültig löschen)$/ }));
};

const verwaltungApi = (extra: Parameters<typeof spieleApi>[0] = {}) =>
  spieleApi({
    "/api/v1/users": { koerper: benutzer },
    "/api/v1/permissions/effective": { koerper: wirksameRechte },
    "POST /api/v1/permissions/preview": { koerper: { personCount: 0, fundCount: 0, rows: [] } },
    [`/api/v1/fonds/${FONDS_ID}/roles`]: { koerper: { daten: [{ benutzerId: BERTA, name: "Berta Beispiel", email: "berta@beispiel.example", aktiv: true, rolle: "bearbeiter" }] } },
    "/api/v1/api-keys": { koerper: { daten: [schluesselZeile()] } },
    [`/api/v1/fonds/${FONDS_ID}/periodensperre`]: { koerper: sperre() },
    "/api/v1/documents/retention": { koerper: { aufbewahrungTage: 30, daten: [], endgueltigGeloescht: 0 } },
    ...extra,
  });

describe("Verwaltung: Zugang", () => {
  it("führt Personen ohne globale Verwaltung zurück zur Startseite und zeigt ihnen keinen Menüpunkt", async () => {
    verwaltungApi({ "/api/v1/me": alsRolle("verwalter") });
    const { router } = rendereApp("/administration");
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    expect(screen.queryByRole("link", { name: "Verwaltung" })).toBeNull();
  });

  it("zeigt globalen Verwaltern den Menüpunkt im Kontomenü", async () => {
    verwaltungApi();
    rendereApp("/dealflow");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /Kontomenü/ }));
    expect(screen.getByRole("menuitem", { name: "Verwaltung" })).toBeTruthy();
  });
});

it.each([
  ["de", "Wechselkurse", "Liste der Wechselkurse"],
  ["en", "Exchange rates", "List of exchange rates"],
])("benennt den Bereich und den Tabellenrahmen der Wechselkurse eindeutig (%s)", async (sprache, titel, tabellenName) => {
  localStorage.setItem("carraway.sprache", sprache);
  verwaltungApi({
    "/api/v1/exchange-rates": {
      koerper: {
        data: [{ id: "kurs-1", date: "2026-11-02", base: "EUR", quote: "USD", rate: "1.10", source: "manual", recordedAt: "2026-11-02T10:00:00Z", current: true }],
      },
    },
  });
  rendereApp("/administration?tab=exchange-rates");

  const abschnitt = within(await karteInnen(titel));
  expect(abschnitt.getByRole("heading", { level: 2, name: titel })).toBeTruthy();
  await abschnitt.findByRole("table");
  expect(screen.getAllByRole("region", { name: titel })).toHaveLength(1);
  expect(within(abschnitt.getByRole("region", { name: tabellenName })).getByRole("table")).toBeTruthy();
});

it("schaltet den automatischen Kursimport per Haken ein und zeigt Ergebnis und Fehler des letzten Laufs", async () => {
  const anfragen = verwaltungApi({
    "/api/v1/exchange-rates": { koerper: { data: [] } },
    "/api/v1/exchange-rates/auto-import": { koerper: { active: false, lastRunAt: "2026-11-02T16:20:00Z", lastResult: "error", lastError: "rate_source_unavailable", lastNewCount: 0, lastConflictCount: 0 } },
    "PUT /api/v1/exchange-rates/auto-import": { koerper: { active: true, lastRunAt: null, lastResult: null, lastError: null, lastNewCount: null, lastConflictCount: null } },
  });
  rendereApp("/administration?tab=exchange-rates");
  const abschnitt = within(await karteInnen("Wechselkurse"));
  const haken = await abschnitt.findByRole("checkbox", { name: "Kurse automatisch importieren" });
  expect((haken as HTMLInputElement).checked).toBe(false);
  expect((await abschnitt.findByRole("status")).textContent).toContain("fehlgeschlagen");
  await userEvent.setup().click(haken);
  await waitFor(() => expect(anfragen.anfragen("PUT", "/api/v1/exchange-rates/auto-import")[0]?.koerper).toEqual({ aktiv: true }));
});

it("bearbeitet die CRM-Zuordnung über beschriftete Felder und eine gemeinsame Formulargruppe", async () => {
  const anfragen = verwaltungApi({
    "/api/v1/integrations": { koerper: { data: [], customFields: [], providers: ["attio", "affinity"], syncAvailable: false } },
    "PUT /api/v1/integrations/affinity": { koerper: { saved: true } },
  });
  rendereApp("/administration?tab=integrationen");
  const nutzer = userEvent.setup();
  const anbieter = await screen.findByRole("combobox", { name: "Anbieter" });
  expect(anbieter.classList.contains("cw-feld__eingabe")).toBe(true);
  await nutzer.selectOptions(anbieter, "affinity");
  const gruppe = within(screen.getByRole("group", { name: "Feldzuordnung" }));
  await nutzer.click(gruppe.getByRole("button", { name: "Feld zuordnen" }));
  await nutzer.type(gruppe.getByRole("textbox", { name: "Quellattribut" }), "name");
  await nutzer.click(gruppe.getByRole("checkbox", { name: "Deals übernehmen" }));
  await nutzer.click(gruppe.getByRole("button", { name: "Phase hinzufügen" }));
  await nutzer.type(gruppe.getByRole("textbox", { name: "Phase im CRM" }), "Neu");
  expect(gruppe.getAllByRole("button", { name: "Entfernen" })).toHaveLength(2);
  expect(anfragen.anfragen("PUT", "/api/v1/integrations/affinity")).toHaveLength(0);
  await nutzer.type(gruppe.getByLabelText("API-Schlüssel oder Zugriffstoken"), "demo-token");
  await nutzer.click(gruppe.getByRole("button", { name: "Verbindung speichern" }));
  await waitFor(() => expect(anfragen.anfragen("PUT", "/api/v1/integrations/affinity")[0]?.koerper).toMatchObject({
    credential: "demo-token",
    mapping: { deals: false, fields: [{ resource: "organization", source: "name", target: "name" }], stages: { Neu: "inbound" } },
  }));
});

it("führt Datenanbieter als Überschriften der zweiten Ebene auf", async () => {
  verwaltungApi({
    "/api/v1/data-providers": {
      koerper: {
        month: "2026-11",
        data: [{ id: "beispiel", label: "Beispieldaten", configured: false, checkedAt: null, lastError: null, monthlyLimit: null, calls: 0 }],
      },
    },
  });
  rendereApp("/administration?tab=data-providers");

  const bereich = within(await screen.findByRole("tabpanel", { name: "Datenanbieter" }));
  expect(await bereich.findByRole("heading", { level: 2, name: "Beispieldaten" })).toBeTruthy();
});

describe("Verwaltung: Benutzer", () => {
  it("listet Personen (ohne technische Benutzer) und legt eine Person mit Startpasswort an", async () => {
    const api = verwaltungApi({ "POST /api/v1/users": { status: 201, koerper: { id: "n1", name: "Neue Person", email: "neu@beispiel.example", aktiv: true, globalVerwalter: false } } });
    rendereApp("/administration");
    const nutzer = userEvent.setup();
    const tabelle = await karteInnen("Benutzer");
    expect(await within(tabelle).findByText("Berta Beispiel")).toBeTruthy();
    expect(within(tabelle).queryByText("API: Export")).toBeNull();
    expect(within(tabelle).getByText("Startpasswort")).toBeTruthy();
    // die eigene Person ist nicht sperrbar
    await nutzer.click(await within(tabelle).findByRole("button", { name: de.verwaltung.benutzer.aktionenFuer("Vera Beispiel") }));
    expect(screen.getByRole("menuitem", { name: "Sperren" }).getAttribute("aria-disabled")).toBe("true");
    await nutzer.keyboard("{Escape}");

    await nutzer.click(screen.getByRole("button", { name: "Benutzer anlegen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Benutzer anlegen" }));
    await nutzer.type(dialog.getByLabelText("Name"), "Neue Person");
    await nutzer.type(dialog.getByLabelText("E-Mail-Adresse"), "neu@beispiel.example");
    await nutzer.type(dialog.getByLabelText("Startpasswort"), "kurz");
    await nutzer.click(dialog.getByRole("button", { name: "Benutzer anlegen" }));
    expect(dialog.getByText(de.passwort.zuKurz(12))).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/users")).toHaveLength(0);
    await nutzer.clear(dialog.getByLabelText("Startpasswort"));
    await nutzer.type(dialog.getByLabelText("Startpasswort"), "Startpasswort-123456");
    await nutzer.click(dialog.getByRole("checkbox"));
    await nutzer.click(dialog.getByRole("button", { name: "Benutzer anlegen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.anfragen("POST", "/api/v1/users")[0]!.koerper).toEqual({ name: "Neue Person", email: "neu@beispiel.example", password: "Startpasswort-123456", globalAdmin: true });
    expect(screen.getByText(de.verwaltung.benutzer.angelegtText("Neue Person"))).toBeTruthy();
  });

  it("sperrt eine Person und zeigt last_admin übersetzt", async () => {
    const api = verwaltungApi({
      [`PATCH /api/v1/users/${BERTA}`]: fehler(409, "last_admin"),
    });
    rendereApp("/administration");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: de.verwaltung.benutzer.aktionenFuer("Berta Beispiel") }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Sperren" }));
    expect((await screen.findByRole("alert")).textContent).toContain(de.fehler.last_admin);
    expect(api.anfragen("PATCH", `/api/v1/users/${BERTA}`)[0]!.koerper).toEqual({ active: false });
  });
});

describe("Verwaltung: Rollen", () => {
  it("weist eine Rolle zu, ändert sie und entzieht sie (204 ohne Körper)", async () => {
    const api = verwaltungApi({
      [`PUT /api/v1/fonds/${FONDS_ID}/roles/${ICH_ID}`]: { koerper: { benutzerId: ICH_ID, fondsId: FONDS_ID, rolle: "freigeber" } },
      [`PUT /api/v1/fonds/${FONDS_ID}/roles/${BERTA}`]: { koerper: {} },
      [`DELETE /api/v1/fonds/${FONDS_ID}/roles/${BERTA}`]: { status: 204, koerper: null },
    });
    rendereApp("/administration?section=roles");
    const nutzer = userEvent.setup();
    const bereich = within(await screen.findByRole("region", { name: "Rollen je Fonds" }));
    expect(await bereich.findByText("Berta Beispiel")).toBeTruthy();
    await nutzer.selectOptions(bereich.getByRole("combobox", { name: "Person" }), ICH_ID);
    await nutzer.selectOptions(bereich.getByRole("combobox", { name: /^Rolle$/ }), "freigeber");
    await nutzer.click(bereich.getByRole("button", { name: "Rolle zuweisen" }));
    await vorschauBestaetigen(nutzer);
    await waitFor(() => expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/roles/${ICH_ID}`)).toHaveLength(1));
    expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/roles/${ICH_ID}`)[0]!.koerper).toEqual({ role: "approver" });

    await nutzer.selectOptions(bereich.getByRole("combobox", { name: "Rolle von Berta Beispiel" }), "freigeber");
    await vorschauBestaetigen(nutzer);
    await waitFor(() => expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/roles/${BERTA}`)).toHaveLength(1));

    await nutzer.click(bereich.getByRole("button", { name: "Berta Beispiel die Rolle an diesem Fonds entziehen" }));
    await vorschauBestaetigen(nutzer);
    await waitFor(() => expect(api.anfragen("DELETE", `/api/v1/fonds/${FONDS_ID}/roles/${BERTA}`)).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Verwaltung: Rollen und Gruppen", () => {
  const ROLLE_ID = "55555555-5555-4555-8555-555555555555";
  const GRUPPE_ID = "44444444-4444-4444-8444-444444444444";
  const stand = {
    fondsOffen: true,
    bereiche: ["portfolio", "finanzen", "kennzahlen", "berichte", "meldewesen", "dealflow", "kontakte", "dokumente", "daten", "fondsverwaltung"],
    rollen: [{ id: ROLLE_ID, name: "Kontakte", beschreibung: null, bereiche: ["kontakte"], bereichStufen: {}, erstelltAm: "2026-11-01T00:00:00.000Z" }],
    gruppen: [{ id: GRUPPE_ID, name: "Relationship Management", beschreibung: null, stufe: "bearbeiter", fondsBeschraenkt: false, bereicheJeFonds: false, fondsIds: [], fondsBereiche: {}, rollenIds: [ROLLE_ID], mitglieder: [BERTA], erstelltAm: "2026-11-01T00:00:00.000Z" }],
  };

  it("zeigt Fondszugriff, Rollen und Gruppen, legt eine Rolle mit Bereichen an und stellt den Fondszugriff um", async () => {
    const api = verwaltungApi({
      "/api/v1/permissions": { koerper: stand },
      "POST /api/v1/permissions/roles": { status: 201, koerper: { ...stand.rollen[0], id: "neu", name: "Controlling", bereiche: ["finanzen", "berichte"] } },
      "PUT /api/v1/permissions/settings": { koerper: { fondsOffen: false } },
    });
    rendereApp("/administration?section=permissions");
    const nutzer = userEvent.setup();
    expect(await screen.findByText("Relationship Management")).toBeTruthy();
    expect(screen.getAllByText("Kontakte").length).toBeGreaterThan(0);
    expect(screen.getByText(de.verwaltung.rechte.alleFonds)).toBeTruthy();

    await nutzer.click(screen.getByRole("button", { name: de.verwaltung.rechte.rolleAnlegen }));
    const dialog = within(await screen.findByRole("dialog", { name: de.verwaltung.rechte.rolleNeu }));
    await nutzer.type(dialog.getByLabelText("Name"), "Controlling");
    await nutzer.click(dialog.getByLabelText("Finanzen und Buchhaltung, Freigeben"));
    expect(dialog.getByLabelText<HTMLInputElement>("Finanzen und Buchhaltung, Bearbeiten").checked).toBe(true);
    await nutzer.click(dialog.getByLabelText("Finanzen und Buchhaltung, Bearbeiten"));
    expect(dialog.getByLabelText<HTMLInputElement>("Finanzen und Buchhaltung, Freigeben").checked).toBe(false);
    await nutzer.click(dialog.getByLabelText("Berichte, Verwalten"));
    await nutzer.click(dialog.getByRole("button", { name: de.verwaltung.wirksam.pruefen }));
    await vorschauBestaetigen(nutzer);
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/permissions/roles")).toHaveLength(1));
    expect(api.anfragen("POST", "/api/v1/permissions/roles")[0]!.koerper).toEqual({ name: "Controlling", description: null, areas: ["finance", "reports"], areaLevels: { finance: "viewer" } });

    await nutzer.click(screen.getByRole("button", { name: de.verwaltung.rechte.zugriff.zugewiesen }));
    await vorschauBestaetigen(nutzer);
    await waitFor(() => expect(api.anfragen("PUT", "/api/v1/permissions/settings")).toHaveLength(1));
    expect(api.anfragen("PUT", "/api/v1/permissions/settings")[0]!.koerper).toEqual({ fundsOpen: false });
  });

  it("öffnet „Rollen und Gruppen“ mit einem Fonds, zu dem die gewählte Gruppe Zugang hat", async () => {
    verwaltungApi({
      "/api/v1/permissions": { koerper: stand },
      "/api/v1/permissions/effective": { koerper: {
        ...wirksameRechte,
        funds: [{ id: "ohne-zugang", name: "Fonds ohne Zugang" }, ...wirksameRechte.funds],
        groups: [{ ...wirksameRechte.groups[0]!, open: false, areasPerFund: true, funds: { [FONDS_ID]: ["finance"] } }],
      } },
    });
    rendereApp("/administration?section=permissions");
    const beitrag = within(await screen.findByRole("table", { name: de.verwaltung.wirksam.beitrag }));
    expect(beitrag.getAllByRole("img", { name: "Ansehen" })).toHaveLength(1);
    expect((screen.getByRole("combobox", { name: /Fonds/ }) as HTMLSelectElement).value).toBe(FONDS_ID);
    expect(screen.queryByText(de.verwaltung.wirksam.keinFonds)).toBeNull();
  });

  it("filtert wirksame Rechte, erklärt Quellen mit Tastatur und verwirft die Vorschau ohne Speichern", async () => {
    const api = verwaltungApi({
      "/api/v1/permissions": { koerper: stand },
      "POST /api/v1/permissions/preview": { koerper: {
        personCount: 1, fundCount: 1, rows: [{
          userId: BERTA, user: "Berta Beispiel", fundId: FONDS_ID, fund: "Beispielfonds I", area: "finance",
          before: "viewer", after: "viewer", sources: { direct: null, groups: [{ name: "Zweite Gruppe", level: "viewer", grantsFund: true, limits: [] }] },
        }, {
          userId: BERTA, user: "Berta Beispiel", fundId: FONDS_ID, fund: "Beispielfonds I", area: "contacts",
          before: "viewer", after: null, sources: { direct: null, groups: [{ name: "Ehemalige Quelle", level: "viewer", grantsFund: false, limits: [] }] },
        }],
      } },
    });
    rendereApp("/administration?section=permissions");
    const nutzer = userEvent.setup();
    const beitrag = within(await screen.findByRole("table", { name: de.verwaltung.wirksam.beitrag }));
    expect(beitrag.getAllByRole("img", { name: "Ansehen" })).toHaveLength(1);
    expect(beitrag.queryByRole("img", { name: "Bearbeiten" })).toBeNull();
    await nutzer.click(screen.getByRole("button", { name: "Berta Beispiel" }));
    const matrix = within(await screen.findByRole("table", { name: de.verwaltung.wirksam.titel }));
    const zelle = matrix.getByRole("button", { name: /Berta Beispiel, Finanzen und Buchhaltung, Betrachter/ });
    zelle.focus();
    await nutzer.keyboard("{Enter}");
    const quellen = within(await screen.findByRole("dialog", { name: /Berta Beispiel, Finanzen und Buchhaltung/ }));
    expect(quellen.getByText("Finanzkreis")).toBeTruthy();
    expect(quellen.getByText(de.verwaltung.wirksam.offen)).toBeTruthy();
    await nutzer.keyboard("{Escape}");
    expect(document.activeElement).toBe(zelle);
    await nutzer.click(screen.getByRole("button", { name: "Personen" }));
    await nutzer.selectOptions(screen.getByLabelText(de.verwaltung.wirksam.bereich), "contacts");
    expect(screen.getByText(de.verwaltung.wirksam.keineErgebnisse)).toBeTruthy();
    await nutzer.click(screen.getByRole("button", { name: de.verwaltung.rechte.zugriff.zugewiesen }));
    const vorschau = within(await screen.findByRole("dialog", { name: de.verwaltung.wirksam.vorschau }));
    expect(await vorschau.findByText(de.verwaltung.wirksam.bleibt)).toBeTruthy();
    expect(vorschau.getByText(/Zweite Gruppe/)).toBeTruthy();
    expect(vorschau.queryByText(/Ehemalige Quelle/)).toBeNull();
    await nutzer.keyboard("{Escape}");
    expect(api.anfragen("PUT", "/api/v1/permissions/settings")).toHaveLength(0);
  });

  it("öffnet die Personenansicht direkt aus der Benutzerverwaltung", async () => {
    verwaltungApi();
    rendereApp("/administration");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: de.verwaltung.benutzer.aktionenFuer("Berta Beispiel") }));
    await nutzer.click(await screen.findByRole("menuitem", { name: de.verwaltung.wirksam.titel }));
    const dialog = within(await screen.findByRole("dialog", { name: /Wirksame Rechte · Berta Beispiel/ }));
    expect(await dialog.findByRole("table", { name: "Ohne Fondsbezug" })).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Ohne Fondsbezug, Kontakte, Bearbeiter" })).toBeTruthy();
  });

  it("Gruppe mit Bereichen je Fonds: Auswahl je Fonds aus den Bereichen ihrer Rollen", async () => {
    const api = verwaltungApi({
      "/api/v1/permissions": { koerper: stand },
      [`PATCH /api/v1/permissions/groups/${GRUPPE_ID}`]: { koerper: { ...stand.gruppen[0], fondsBeschraenkt: true, bereicheJeFonds: true, fondsIds: [FONDS_ID], fondsBereiche: { [FONDS_ID]: ["kontakte"] } } },
    });
    rendereApp("/administration?section=permissions");
    const nutzer = userEvent.setup();
    expect(await screen.findByText("Relationship Management")).toBeTruthy();
    const gruppen = within(screen.getAllByRole("region", { name: de.verwaltung.rechte.gruppenTitel })[0]!);
    await nutzer.click(gruppen.getByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: de.verwaltung.rechte.bearbeiten }));
    const dialog = within(await screen.findByRole("dialog", { name: "Relationship Management" }));
    await nutzer.click(dialog.getByLabelText(de.verwaltung.rechte.fondsBeschraenkt));
    await nutzer.click(dialog.getByLabelText("Beispielfonds I"));
    await nutzer.click(dialog.getByLabelText(de.verwaltung.rechte.bereicheJeFonds));
    const jeFonds = within(dialog.getByRole("group", { name: de.verwaltung.rechte.bereicheJeFondsLegende("Beispielfonds I") }));
    await nutzer.click(jeFonds.getByLabelText("Kontakte"));
    await nutzer.click(dialog.getByRole("button", { name: de.verwaltung.wirksam.pruefen }));
    await vorschauBestaetigen(nutzer);
    await waitFor(() => expect(api.anfragen("PATCH", `/api/v1/permissions/groups/${GRUPPE_ID}`)).toHaveLength(1));
    expect(api.anfragen("PATCH", `/api/v1/permissions/groups/${GRUPPE_ID}`)[0]!.koerper).toMatchObject({ fundsRestricted: true, areasPerFund: true, fundIds: [FONDS_ID], fundAreas: { [FONDS_ID]: ["contacts"] } });
  });
});

describe("Verwaltung: API-Schlüssel", () => {
  it("erklärt die API beim Bereich: Basis-Adresse, Dokumentation und openapi.json öffnen im neuen Tab", async () => {
    verwaltungApi();
    rendereApp("/administration?tab=keys");
    expect(await screen.findByRole("heading", { name: de.verwaltung.schluessel.api.titel })).toBeTruthy();
    expect(screen.getByText(`${window.location.origin}/api/v1`)).toBeTruthy();
    const doku = screen.getByRole("link", { name: de.verwaltung.schluessel.api.doku });
    expect(doku.getAttribute("href")).toBe("/api/v1/docs");
    expect(doku.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: de.verwaltung.schluessel.api.spec }).getAttribute("href")).toBe("/api/v1/openapi.json");
  });

  it("zeigt den neuen Schlüssel genau einmal, nicht im Cache, und die Liste danach nur mit Vorschau", async () => {
    const klartext = "cwk_GEHEIMER-KLARTEXT-nur-einmal-0123456789";
    const api = verwaltungApi({ "POST /api/v1/api-keys": { status: 201, koerper: { ...schluesselZeile({ name: "Neuer Schlüssel", vorschau: "cwk_GEHEIM" }), schluessel: klartext } } });
    const { queryClient } = rendereApp("/administration?section=keys");
    const nutzer = userEvent.setup();
    expect(await screen.findByText("cwk_ab12cd…")).toBeTruthy();
    await nutzer.click(screen.getByRole("button", { name: "Schlüssel anlegen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Schlüssel anlegen" }));
    await nutzer.click(dialog.getByRole("button", { name: "Schlüssel anlegen" }));
    expect(dialog.getByText(de.verwaltung.schluessel.form.nameFehlt)).toBeTruthy();
    await nutzer.type(dialog.getByLabelText("Name"), "Neuer Schlüssel");
    await nutzer.selectOptions(dialog.getByLabelText("Beispielfonds I"), "schreiben");
    await nutzer.click(dialog.getByRole("button", { name: "Schlüssel anlegen" }));

    const erzeugt = within(await screen.findByRole("dialog", { name: "Schlüssel angelegt" }));
    expect(erzeugt.getByText(klartext)).toBeTruthy();
    expect(erzeugt.getByText(de.verwaltung.schluessel.form.einmaligText)).toBeTruthy();
    expect(erzeugt.getByRole("button", { name: "Schlüssel kopieren" })).toBeTruthy();
    const anfrage = api.anfragen("POST", "/api/v1/api-keys")[0]!.koerper as { name: string; scopes: unknown; expiresAt: string };
    expect(anfrage.name).toBe("Neuer Schlüssel");
    expect(anfrage.scopes).toEqual([{ fundId: FONDS_ID, permission: "write" }]);
    // Der Klartext liegt in keinem Cache.
    const alleDaten = JSON.stringify([...queryClient.getQueryCache().getAll().map((q) => q.state.data), ...queryClient.getMutationCache().getAll().map((m) => m.state.data)]);
    expect(alleDaten).not.toContain("GEHEIMER-KLARTEXT");

    await nutzer.click(erzeugt.getByRole("button", { name: "Schließen" }));
    expect(screen.queryByText(klartext)).toBeNull();
    await nutzer.click(screen.getByRole("button", { name: "Schlüssel anlegen" }));
    expect(screen.queryByText(klartext)).toBeNull();
  });

  it("bietet den Umfang für KI-Clients nur bei aktivem Modul an, im Standard nur lesen, und schreiben nur mit Schreibrecht", async () => {
    const ohneModul = verwaltungApi();
    const erste = rendereApp("/administration?section=keys");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Schlüssel anlegen" }));
    const kern = within(await screen.findByRole("dialog", { name: "Schlüssel anlegen" }));
    expect(kern.queryByLabelText(de.verwaltung.schluessel.form.mcp)).toBeNull();
    expect(ohneModul.anfragen("POST", "/api/v1/api-keys")).toHaveLength(0);
    erste.unmount();

    const api = verwaltungApi({
      "/api/v1/environment": { koerper: { ...umgebungAlsApi(umgebungDaten), modules: ["mcp"] } },
      "POST /api/v1/api-keys": { status: 201, koerper: { ...schluesselZeile({ mcpUmfang: "schreiben" }), schluessel: "cwk_x" } },
    });
    rendereApp("/administration?section=keys");
    await nutzer.click(await screen.findByRole("button", { name: "Schlüssel anlegen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Schlüssel anlegen" }));
    const umfang = (await dialog.findByLabelText(de.verwaltung.schluessel.form.mcp)) as HTMLSelectElement;
    expect(umfang.value).toBe("lesen");
    await nutzer.type(dialog.getByLabelText("Name"), "Agent");
    await nutzer.selectOptions(dialog.getByLabelText("Beispielfonds I"), "lesen");
    await nutzer.selectOptions(umfang, "schreiben");
    await nutzer.click(dialog.getByRole("button", { name: "Schlüssel anlegen" }));
    expect(await dialog.findByText(de.verwaltung.schluessel.form.mcpBrauchtSchreibrecht)).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/api-keys")).toHaveLength(0);
    await nutzer.selectOptions(dialog.getByLabelText("Beispielfonds I"), "schreiben");
    await nutzer.click(dialog.getByRole("button", { name: "Schlüssel anlegen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/api-keys")).toHaveLength(1));
    expect(api.anfragen("POST", "/api/v1/api-keys")[0]!.koerper).toMatchObject({ mcpScope: "write", scopes: [{ fundId: FONDS_ID, permission: "write" }] });
  });

  it("widerruft einen Schlüssel erst nach einer zweiten Bestätigung", async () => {
    const api = verwaltungApi({ [`DELETE /api/v1/api-keys/${SCHLUESSEL_ID}`]: { koerper: schluesselZeile({ status: "widerrufen", widerrufenAm: "2026-11-20T00:00:00.000Z" }) } });
    rendereApp("/administration?section=keys");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Schlüssel Berichtsexport widerrufen" }));
    expect(api.anfragen("DELETE", `/api/v1/api-keys/${SCHLUESSEL_ID}`)).toHaveLength(0);
    await nutzer.click(screen.getByRole("button", { name: "Schlüssel Berichtsexport endgültig widerrufen" }));
    await waitFor(() => expect(api.anfragen("DELETE", `/api/v1/api-keys/${SCHLUESSEL_ID}`)).toHaveLength(1));
  });
});

describe("Verwaltung: Periodensperre", () => {
  it("zeigt die Sperre, schiebt sie vor, und verlangt beim Zurücknehmen einen Grund (am Formular und vom Server)", async () => {
    let versuche = 0;
    const api = verwaltungApi({
      [`PUT /api/v1/fonds/${FONDS_ID}/periodensperre`]: () => {
        versuche++;
        return versuche === 2
          ? { status: 400, koerper: { error: { code: "invalid_input", message: "x", fields: [{ field: "grund", code: "reason_required", message: "x" }] } } }
          : { koerper: sperre({ gesperrtBis: "2026-09-30" }) };
      },
    });
    rendereApp("/administration?section=lock");
    const nutzer = userEvent.setup();
    const bereich = within(await screen.findByRole("region", { name: "Periodensperre" }));
    expect(await bereich.findByText("30.06.2026")).toBeTruthy();
    expect(bereich.getByText(/Vera Beispiel, /)).toBeTruthy();
    expect(bereich.getByText("Quartal abgeschlossen")).toBeTruthy();

    const datum = bereich.getByLabelText("Neues Sperrdatum");
    fireEvent.change(datum, { target: { value: "2026-09-30" } });
    await nutzer.click(bereich.getByRole("button", { name: "Sperre setzen" }));
    await waitFor(() => expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/periodensperre`)).toHaveLength(1));
    expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/periodensperre`)[0]!.koerper).toEqual({ gesperrtBis: "2026-09-30" });
    expect(await bereich.findByText(de.verwaltung.sperre.gesetztMeldung)).toBeTruthy();

    // zurück: Begründung wird Pflicht, ohne Begründung wird nichts gesendet
    fireEvent.change(datum, { target: { value: "2026-03-31" } });
    expect(bereich.getByText(de.verwaltung.sperre.zurueckHinweis)).toBeTruthy();
    await nutzer.click(bereich.getByRole("button", { name: "Sperre zurücknehmen" }));
    expect(bereich.getByText(feldpruefungTexte.de.pflicht)).toBeTruthy();
    expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/periodensperre`)).toHaveLength(1);
    await nutzer.type(bereich.getByLabelText(/Begründung/), "Korrektur Q1");
    await nutzer.click(bereich.getByRole("button", { name: "Sperre zurücknehmen" }));
    // der Server lehnt (hier gespielt) trotzdem ab: Feldfehler am Feld
    expect(await bereich.findByText(de.feldfehler.reason_required)).toBeTruthy();
    expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/periodensperre`)[1]!.koerper).toEqual({ gesperrtBis: "2026-03-31", grund: "Korrektur Q1" });
  });
});

describe("Verwaltung: Navigation", () => {
  it("nennt auf jedem Ort den Ort als Seitentitel und im Kopf der Bereichsleiste", async () => {
    verwaltungApi();
    rendereApp("/administration?tab=schluessel");
    expect(await screen.findByRole("heading", { level: 1, name: de.verwaltung.orte.zugangswege })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: de.verwaltung.orte.benutzerrechte })).toBeNull();
    // Der Kopf der Bereichsleiste nennt denselben Ort (neben dem aktiven Eintrag der Leiste).
    expect(screen.getAllByText(de.verwaltung.orte.zugangswege).length).toBeGreaterThanOrEqual(2);
  });

  it("zeigt sieben englisch beschriftete Orte und wechselt Orte und Reiter mit der Tastatur", async () => {
    localStorage.setItem("carraway.sprache", "en");
    verwaltungApi();
    const { router } = rendereApp("/administration");
    const nutzer = userEvent.setup();
    expect(await screen.findByRole("heading", { name: en.verwaltung.orte.benutzerrechte })).toBeTruthy();
    const leiste = within(screen.getByRole("navigation", { name: "Main navigation" }));
    const links = leiste.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(Object.values(en.verwaltung.orte));
    expect(links.every((link) => link.querySelector('svg[data-glyph]:not([data-glyph^="Caret"])[aria-hidden="true"]'))).toBe(true);
    expect(screen.getByRole("link", { name: "Back" }).getAttribute("href")).toBe("/funds");

    const benutzer = leiste.getByRole("link", { name: "Users and permissions", current: "page" });
    benutzer.focus();
    await nutzer.keyboard("{ArrowDown}");
    const zugaenge = leiste.getByRole("link", { name: "Access methods" });
    expect(document.activeElement).toBe(zugaenge);
    await nutzer.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "schluessel" }));
    expect(zugaenge.getAttribute("aria-current")).toBe("page");

    await nutzer.click(benutzer);
    const reiter = within(await screen.findByRole("tablist", { name: "Users and permissions" }));
    reiter.getByRole("tab", { name: "Users", selected: true }).focus();
    await nutzer.keyboard("{End}{Enter}");
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "rollen" }));
    expect(await screen.findByRole("tabpanel", { name: "Roles per fund" })).toBeTruthy();
    expect(benutzer.getAttribute("aria-current")).toBe("page");
  });

  it.each([
    ["users", "Benutzer und Rechte", "Benutzer"],
    ["permissions", "Benutzer und Rechte", "Rollen und Gruppen"],
    ["roles", "Benutzer und Rechte", "Rollen je Fonds"],
    ["metrics", "Kennzahlen und Meldewesen", "Kennzahlenkatalog und Bewertungsrichtlinien"],
    ["reporting", "Kennzahlen und Meldewesen", "Meldewesen"],
    ["exchange-rates", "Kennzahlen und Meldewesen", "Wechselkurse"],
    ["contact-sync", "Kontakte und Anbindungen", "Kontakte aus Postfach"],
    ["integrations", "Kontakte und Anbindungen", "CRM-Anbindungen"],
    ["data-providers", "Kontakte und Anbindungen", "Datenanbieter"],
    ["lock", "Betrieb", "Periodensperre"],
    ["data", "Betrieb", "Export und API"],
    ["operations", "Betrieb", "Betrieb"],
  ])("öffnet ?tab=%s im Ort %s und wählt %s", async (adresse, ort, name) => {
    verwaltungApi();
    rendereApp(`/administration?tab=${adresse}`);
    expect(await screen.findByRole("tabpanel", { name })).toBeTruthy();
    const leiste = within(screen.getByRole("navigation", { name: "Hauptnavigation" }));
    expect(leiste.getByRole("link", { name: ort, current: "page" })).toBeTruthy();
  });

  it.each([
    ["keys", "Zugangswege", de.verwaltung.schluessel.titel],
    ["profile", "Stammdaten", "Manager-Profil"],
    ["mail", "Anmeldung und Mail", de.mail.versand.status.titel],
  ])("öffnet ?tab=%s im Ort %s mit der Überschrift %s", async (adresse, ort, titel) => {
    verwaltungApi();
    rendereApp(`/administration?tab=${adresse}`);
    expect(await screen.findByRole("heading", { name: titel })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name: ort, current: "page" })).toBeTruthy();
  });
});

describe("Verwaltung: Export und API", () => {
  it("bietet globalen Verwaltern den Vollexport als Download mit Erklärung und den Link zur API-Dokumentation", async () => {
    verwaltungApi();
    rendereApp("/administration?section=data");
    const knopf = await screen.findByRole("link", { name: de.datenuebernahme.export.knopf });
    expect(knopf.getAttribute("href")).toBe("/api/v1/export?format=zip");
    expect(knopf.hasAttribute("download")).toBe(true);
    // Erklärung: was drin ist, was nicht, dass es protokolliert wird
    expect(screen.getByText(de.datenuebernahme.export.enthaeltListe[1]!)).toBeTruthy();
    expect(screen.getByText(de.datenuebernahme.export.ausgeschlossenListe[0]!)).toBeTruthy();
    expect(screen.getByText(de.datenuebernahme.export.protokolliert)).toBeTruthy();
    const doku = screen.getByRole("link", { name: de.datenuebernahme.api.doku });
    expect(doku.getAttribute("href")).toBe("/api/v1/docs");
    expect(doku.getAttribute("target")).toBe("_blank");
    expect(doku.getAttribute("rel")).toContain("noopener");
    // Hilfe für Integrationen: Idempotency-Key und Stapel
    expect(screen.getByText(/Idempotency-Key: Schicken Sie/)).toBeTruthy();
    expect(screen.getByText(/POST \/api\/v1\/batch: bis zu 100/)).toBeTruthy();
  });

  it("zeigt den Export nicht, wenn die Person keine globale Verwaltung hat (Weiterleitung)", async () => {
    verwaltungApi({ "/api/v1/me": alsRolle("verwalter") });
    const { router } = rendereApp("/administration?section=data");
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    expect(screen.queryByRole("link", { name: de.datenuebernahme.export.knopf })).toBeNull();
  });

  it("zeigt gelöschte Dokumente mit dem Datum, ab dem die Datei entfernt wird, und den Grund, wenn sie bleibt", async () => {
    verwaltungApi({
      "/api/v1/documents/retention": {
        koerper: {
          aufbewahrungTage: 30,
          endgueltigGeloescht: 2,
          daten: [
            { id: "d1", dateiname: "vertrag-alt.pdf", groesse: 1000, geloeschtAm: "2026-10-01T08:00:00.000Z", geloeschtVon: ICH_ID, entferntAb: "2026-10-31T08:00:00.000Z", faellig: true, haltegrund: "fundstelle" },
            { id: "d2", dateiname: "protokoll.pdf", groesse: 1000, geloeschtAm: "2026-11-10T08:00:00.000Z", geloeschtVon: ICH_ID, entferntAb: "2026-12-10T08:00:00.000Z", faellig: false, haltegrund: null },
          ],
        },
      },
    });
    rendereApp("/administration?section=data");
    const tabelle = await screen.findByRole("region", { name: de.datenuebernahme.aufbewahrung.tabelle });
    expect(within(tabelle).getByText("vertrag-alt.pdf")).toBeTruthy();
    expect(within(tabelle).getByText(de.datenuebernahme.aufbewahrung.haltegrund.fundstelle!)).toBeTruthy();
    expect(within(tabelle).getByText("10.12.2026")).toBeTruthy();
    expect(within(tabelle).getByText(de.datenuebernahme.aufbewahrung.stand.wartet)).toBeTruthy();
    expect(screen.getByText(de.datenuebernahme.aufbewahrung.text(30))).toBeTruthy();
    expect(screen.getByText(de.datenuebernahme.aufbewahrung.endgueltig(2))).toBeTruthy();
  });

  it("holt die Fassungen früher freigegebener LP-Berichte nach und zeigt Ergebnis und übersprungene Berichte", async () => {
    const api = verwaltungApi({
      "POST /api/v1/reports/backfill-variants": { koerper: { geprueft: 2, angelegt: [{ berichtId: "b1", varianten: 3 }], uebersprungen: [{ berichtId: "b2", grund: "nicht_reproduzierbar" }] } },
    });
    rendereApp("/administration?section=data");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: de.datenuebernahme.varianten.knopf }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/reports/backfill-variants")).toHaveLength(1));
    expect(await screen.findByText(de.datenuebernahme.varianten.ergebnis(2, 1))).toBeTruthy();
    expect(screen.getByText(de.datenuebernahme.varianten.uebersprungen(de.datenuebernahme.varianten.gruende.nicht_reproduzierbar!, "b2"))).toBeTruthy();
  });

  it("beschriftet Export und API auf Englisch", async () => {
    localStorage.setItem("carraway.sprache", "en");
    verwaltungApi();
    rendereApp("/administration?section=data");
    expect(await screen.findByRole("link", { name: en.datenuebernahme.export.knopf })).toBeTruthy();
    expect(screen.getByRole("link", { name: en.datenuebernahme.api.doku })).toBeTruthy();
    expect(screen.getByRole("tab", { name: en.verwaltung.reiter.daten, selected: true })).toBeTruthy();
  });
});

const betriebStatus = (extra: Record<string, unknown> = {}) => ({
  ampel: "warnung",
  erzeugtAm: "2026-11-21T10:15:00.000Z",
  datenbank: { erreichbar: true },
  migrationen: { ok: true, bekannt: 45, angewendet: 45, meldung: null },
  worker: { status: "ausgefallen", herzschlagAlterSekunden: 125, grenzeSekunden: 30 },
  rueckstaende: {
    snapshots: { anzahl: 0, aeltesterSekunden: 0 },
    mail: { anzahl: 3, aeltesterSekunden: 700 },
    auslesung: null,
    register: { anzahl: 0, aeltesterSekunden: 0 },
    warnungSekunden: 300,
  },
  speicher: { beschreibbar: true },
  smtp: { konfiguriert: false },
  erweiterungen: {},
  ...extra,
});

describe("Verwaltung: Betrieb", () => {
  it("zeigt Datenbank, Migrationen, Worker, Rückstände, Ablage und SMTP", async () => {
    verwaltungApi({ "/api/v1/operations/status": { koerper: betriebStatus() } });
    rendereApp("/administration?section=operations");
    const tabelle = within(await screen.findByRole("region", { name: de.verwaltung.betrieb.tabelle }));
    expect(tabelle.getByText("Alle 45 Migrationen angewendet")).toBeTruthy();
    expect(tabelle.getByText("Letzter Herzschlag vor 2 min, der Worker gilt als ausgefallen")).toBeTruthy();
    expect(tabelle.getByText("3 wartend, der älteste seit 12 min")).toBeTruthy();
    expect(tabelle.getByText(de.verwaltung.betrieb.smtp.aus)).toBeTruthy();
    // Rückstand der KI-Auslesung und KI-Anbieter zeigt nur der Build „Voll“ (ee/web/src/kern-tests/Verwaltung.test.tsx).
    expect(tabelle.queryByText(/KI-Anbieter/)).toBeNull();
    expect(screen.getAllByText(de.verwaltung.betrieb.ampel.warnung).length).toBeGreaterThan(1);
  });

  it("meldet eine Störung bei falschem Migrationsstand und nicht beschreibbarer Ablage", async () => {
    verwaltungApi({
      "/api/v1/operations/status": { koerper: betriebStatus({ ampel: "fehler", migrationen: { ok: false, bekannt: 45, angewendet: 44, meldung: "fehlt" }, speicher: { beschreibbar: false } }) },
    });
    rendereApp("/administration?section=operations");
    expect(await screen.findByText(de.verwaltung.betrieb.migrationen.fehler)).toBeTruthy();
    expect(screen.getByText(de.verwaltung.betrieb.speicher.fehler)).toBeTruthy();
    expect(screen.getAllByText(de.verwaltung.betrieb.ampel.fehler).length).toBeGreaterThan(1);
  });

  it("beschriftet den Bereich auf Englisch", async () => {
    localStorage.setItem("carraway.sprache", "en");
    verwaltungApi({ "/api/v1/operations/status": { koerper: betriebStatus({ ampel: "ok", worker: { status: "ok", herzschlagAlterSekunden: 4, grenzeSekunden: 30 }, smtp: { konfiguriert: true } }) } });
    rendereApp("/administration?section=operations");
    const tabelle = within(await screen.findByRole("region", { name: en.verwaltung.betrieb.tabelle }));
    expect(tabelle.getByText("Last heartbeat 4 s ago")).toBeTruthy();
    expect(tabelle.getByText(en.verwaltung.betrieb.smtp.an)).toBeTruthy();
    expect(screen.getByRole("tab", { name: en.verwaltung.reiter.betrieb, selected: true })).toBeTruthy();
  });
});

describe("Verwaltung: Einladung per Mail", () => {
  const MIT_MAIL = { koerper: { umgebung: "echt", einrichtungOffen: false, anmeldung: { zweiFaktorPflicht: true, registrierungOffen: false, anbieter: [], passwortZuruecksetzen: true, einladungsmail: true } } };
  const eingeladen = person("e1", "Emil Eingeladen", { einladungOffen: true, zweiFaktorAktiv: false });

  it("ohne Mandantenserver erklärt der Dialog die Einrichtung und bietet die vertrauliche Linkübergabe", async () => {
    verwaltungApi();
    rendereApp("/administration");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Benutzer anlegen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Benutzer anlegen" }));
    expect(dialog.getByRole("link", { name: de.mail.versand.einrichten }).getAttribute("href")).toContain("tab=mail");
    expect(dialog.getByRole("option", { name: de.mail.versand.linkWeitergeben })).toBeTruthy();
    expect(dialog.getByLabelText("Startpasswort")).toBeTruthy();
  });

  it("mit Mailversand lädt der Dialog ohne Passwort ein und sendet die Sprache der Oberfläche", async () => {
    const api = verwaltungApi({ "/api/v1/environment": MIT_MAIL, "POST /api/v1/users": { status: 201, koerper: { id: "n1", name: "Neue Person", email: "neu@beispiel.example", aktiv: true, globalVerwalter: false, einladung: true } } });
    rendereApp("/administration");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Benutzer anlegen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Benutzer anlegen" }));
    await nutzer.type(dialog.getByLabelText("Name"), "Neue Person");
    await nutzer.type(dialog.getByLabelText("E-Mail-Adresse"), "neu@beispiel.example");
    await nutzer.selectOptions(dialog.getByLabelText(de.verwaltung.einladung.zugang), "einladung");
    expect(dialog.queryByLabelText("Startpasswort")).toBeNull();
    expect(dialog.getByText(de.verwaltung.einladung.mailHilfe)).toBeTruthy();
    await nutzer.click(dialog.getByRole("button", { name: "Benutzer anlegen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.anfragen("POST", "/api/v1/users")[0]!.koerper).toEqual({ name: "Neue Person", email: "neu@beispiel.example", globalAdmin: false, language: "de" });
    expect(screen.getByText(de.verwaltung.einladung.angelegtText("Neue Person"))).toBeTruthy();
  });

  it("zeigt offene Einladungen und sendet sie erneut", async () => {
    const api = verwaltungApi({
      "/api/v1/environment": MIT_MAIL,
      "/api/v1/users": { koerper: { daten: [...benutzer.daten, eingeladen] } },
      [`POST /api/v1/users/e1/invitation`]: { status: 204, koerper: null },
    });
    rendereApp("/administration");
    const tabelle = await karteInnen("Benutzer");
    expect(await within(tabelle).findByText(de.verwaltung.einladung.offen)).toBeTruthy();
    const nutzer = userEvent.setup();
    await nutzer.click(await within(tabelle).findByRole("button", { name: de.verwaltung.benutzer.aktionenFuer("Emil Eingeladen") }));
    await nutzer.click(await screen.findByRole("menuitem", { name: de.verwaltung.einladung.erneut }));
    expect(await screen.findByText(de.verwaltung.einladung.erneutGesendet("Emil Eingeladen"))).toBeTruthy();
    expect(api.anfragen("POST", "/api/v1/users/e1/invitation")[0]!.koerper).toEqual({ language: "de" });
  });

  it("zeigt die Gültigkeit des Links und eine abgelaufene Einladung mit Datum (Rückmeldung aus dem Bewertungstest)", async () => {
    const offen = person("e2", "Ella Offen", { einladungOffen: true, zweiFaktorAktiv: false, einladungBis: "2099-01-05T10:00:00.000Z" });
    const abgelaufen = person("e3", "Arne Abgelaufen", { einladungOffen: true, zweiFaktorAktiv: false, einladungBis: "2026-01-05T10:00:00.000Z" });
    verwaltungApi({ "/api/v1/environment": MIT_MAIL, "/api/v1/users": { koerper: { daten: [...benutzer.daten, offen, abgelaufen] } } });
    rendereApp("/administration");
    const tabelle = await karteInnen("Benutzer");
    expect(within(await within(tabelle).findByRole("row", { name: /Ella Offen/ })).getByText(/^Einladung offen bis 05\.01\.99/)).toBeTruthy();
    expect(within(within(tabelle).getByRole("row", { name: /Arne Abgelaufen/ })).getByText(/^Einladung abgelaufen am 05\.01\.26/)).toBeTruthy();
  });

  it("ohne Mailversand für Einladungen erzeugt der Knopf einen neuen Link zum Kopieren statt eines Fehlers", async () => {
    const link = "https://carraway.example/password/set#token=neu";
    const api = verwaltungApi({
      "/api/v1/users": { koerper: { daten: [...benutzer.daten, eingeladen] } },
      [`POST /api/v1/users/e1/invitation`]: { status: 200, koerper: { link } },
    });
    rendereApp("/administration");
    const tabelle = await karteInnen("Benutzer");
    const nutzer = userEvent.setup();
    await nutzer.click(await within(tabelle).findByRole("button", { name: de.verwaltung.benutzer.aktionenFuer("Emil Eingeladen") }));
    expect(screen.queryByRole("menuitem", { name: de.verwaltung.einladung.erneut })).toBeNull();
    await nutzer.click(await screen.findByRole("menuitem", { name: de.verwaltung.einladung.neuerLink }));
    const panel = await screen.findByRole("dialog", { name: de.mail.versand.linkWeitergeben });
    expect((within(panel).getByLabelText(de.mail.versand.linkWeitergeben) as HTMLInputElement).value).toBe(link);
    expect(api.anfragen("POST", "/api/v1/users/e1/invitation")[0]!.koerper).toEqual({ language: "de", delivery: "link" });
    expect(screen.queryByText(de.mail.versand.fehlt)).toBeNull();
  });

  it("Texte der Einladung sind auf Englisch vorhanden", () => {
    expect(en.verwaltung.einladung.abgelaufen("X")).toContain("expired");
    expect(en.verwaltung.einladung.neuerLink).toContain("link");
    expect(en.verwaltung.einladung.perMail).not.toBe(de.verwaltung.einladung.perMail);
    expect(en.verwaltung.einladung.angelegtText("X")).toContain("72 hours");
  });
});

it("zeigt eine CRM-Vorschau und gibt den ausgewählten Lauf frei", async () => {
  const runId = "0b46db93-395e-41e9-8e1c-593b6946e005";
  const api = verwaltungApi({
    "/api/v1/integrations": { koerper: { data: [{ provider: "attio", mode: "import", mapping: { deals: true, notes: false, lists: [], fields: [], stages: {} } }], providers: ["attio", "affinity"], customFields: [], syncAvailable: false } },
    "/api/v1/integrations/attio/runs": { koerper: { data: [{ id: runId, createdAt: "2026-07-03T00:00:00Z", status: "preview", received: 4, applied: 0, matched: 1, skipped: 2, skipReasons: { resolution_missing: 2 } }], sample: [{ record: { name: "Example" } }] } },
    ["POST /api/v1/integrations/runs/" + runId + "/apply"]: { status: 202, koerper: { accepted: true } },
  });
  rendereApp("/administration?tab=integrations");
  const freigabe = await screen.findByRole("button", { name: "Vorschau übernehmen" });
  expect(screen.getByText("2 × Für das Closing fehlt ein zustimmender Beschluss.")).toBeTruthy();
  expect(screen.getByText("4 / 1 / 0")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Synchronisierung starten" })).toBeNull();
  await userEvent.click(freigabe);
  await waitFor(() => expect(api.anfragen("POST", "/api/v1/integrations/runs/" + runId + "/apply")).toHaveLength(1));
});
