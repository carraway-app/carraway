import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { merkeFonds } from "../zustand";
import { setzeStartseite } from "../lib/startseite";
import { BERICHT_ID, BET_ID, DEAL_ID, FONDS_ID, ICH_ID, ORG_A, ZL_ID, alsRolle, alsSchmalesFenster, beteiligungDaten, fondsDaten, ichDaten, rendereApp, spieleApi, uebersichtDaten, waehleFonds } from "../test/hilfen";

const url = `/funds/${FONDS_ID}`;
const NAV_SCHLUESSEL = `carraway.nav.${ICH_ID}`;

/** Rahmen der Anwendung (Etappe 19): Seitenleiste mit Gruppen, Schmal-Modus, Konto unten links, Pfad in der Kopfzeile. */
describe("Rahmen: Seitenleiste", () => {
  it.each([
    ["/administration", "Benutzer und Rechte", "Users"],
    [`/deals/${DEAL_ID}`, "Übersicht", "House"],
    [`/investments/${BET_ID}`, "Lage", "House"],
    // Eine Firma öffnet die Unternehmensakte; ohne Position beginnt sie bei den Kontakten.
    [`/organizations/${ORG_A}`, "Kontakte und Zusammenarbeit", "Users"],
    ["/people/p1", "Unternehmen", "Buildings"],
  ])("zeigt in %s Symbole an allen Zielen und Chevrons an Gruppenköpfen", async (pfad, name, glyph) => {
    spieleApi({
      "/api/v1/personen/p1": { koerper: { id: "p1", vorname: "Anna", nachname: "Berger", email: "anna@beispiel.example", funktion: null, organisation: null, zusammengefuehrtIn: null, rollen: [], letzteAktivitaet: null } },
    });
    rendereApp(pfad);
    await waitFor(() => expect(screen.getByRole("complementary", { name: "Seitenleiste" }).getAttribute("data-kontext")).toBe("objekt"));
    const nav = within(screen.getByRole("navigation", { name: "Hauptnavigation" }));
    const links = nav.getAllByRole("link");
    expect(links.every((link) => link.querySelector('svg[data-glyph]:not([data-glyph^="Caret"])[aria-hidden="true"]'))).toBe(true);
    expect(nav.getByRole("link", { name: new RegExp(`^${name}(?:\\s*\\d+)?$`), current: "page" }).querySelector(`svg[data-glyph="${glyph}"]`)).toBeTruthy();
    for (const kopf of nav.queryAllByRole("button", { expanded: true })) {
      expect(kopf.querySelector('svg[data-glyph="CaretDown"]')).toBeTruthy();
    }
  });

  it("im Fonds: Umschalter oben, dieselben Fachgebiete mit Zeichen, Ziele im Fonds (Entscheidung 530)", async () => {
    alsSchmalesFenster();
    spieleApi();
    rendereApp(url);
    const leiste = within(await screen.findByRole("complementary", { name: "Seitenleiste" }));
    const nav = within(leiste.getByRole("navigation", { name: "Hauptnavigation" }));
    // Kein Rückweg „Alle Bereiche“ mehr: „Alle Fonds“ steht im Umschalter, auch mit nur einem Fonds.
    expect(leiste.queryByRole("link", { name: "Alle Bereiche" })).toBeNull();
    expect(leiste.getByRole("button", { name: "Beispielfonds I, Fonds auswählen" })).toBeTruthy();
    for (const gruppe of ["Portfolio", "Fonds und Investoren", "Finanzen", "Beziehungen", "Daten"]) expect(nav.getByRole("list", { name: gruppe })).toBeTruthy();
    for (const eintrag of ["Übersicht", "Unternehmen", "Bewertungen", "Kennzahlenabfragen", "Planung", "Zielfonds", "Kapitalkonten", "Berichte", "Meldungen", "Stammdaten", "Dokumente", "Journal", "Belege", "Zinsen", "Buchhaltung", "Dealflow", "Kontakte", "Wiedervorlagen"]) {
      expect(nav.getByRole("link", { name: eintrag }).querySelector("svg[data-glyph]")).not.toBeNull();
    }
    expect(nav.getByRole("link", { name: "Übersicht" }).getAttribute("aria-current")).toBe("page");
    expect(nav.getByRole("link", { name: "Belege" }).getAttribute("href")).toBe(`/funds/${FONDS_ID}/vouchers`);
    expect(nav.getByRole("link", { name: "Unternehmen" }).getAttribute("href")).toBe(`/companies?fundId=${FONDS_ID}`);
    expect(screen.queryByRole("combobox", { name: "Fonds" })).toBeNull();
    expect(nav.queryByRole("link", { name: "Verwaltung" })).toBeNull();
  });

  it("unter „Alle Fonds“: Listen über alle Fonds, Seiten je Fonds führen auf die Fondswahl", async () => {
    alsSchmalesFenster();
    spieleApi();
    rendereApp("/dealflow");
    const leiste = within(await screen.findByRole("complementary", { name: "Seitenleiste" }));
    const nav = within(leiste.getByRole("navigation", { name: "Hauptnavigation" }));
    expect(leiste.getByRole("button", { name: "Alle Fonds, Fonds auswählen" })).toBeTruthy();
    expect(nav.getByRole("link", { name: "Dealflow" }).getAttribute("aria-current")).toBe("page");
    expect(nav.getByRole("link", { name: "Übersicht" }).getAttribute("href")).toBe("/portfolio");
    expect(nav.getByRole("link", { name: "Bewertungen" }).getAttribute("href")).toBe("/valuations");
    expect(nav.getByRole("link", { name: "Berichte" }).getAttribute("href")).toBe("/reports");
    expect(nav.getByRole("link", { name: "Planung" }).getAttribute("href")).toBe("/funds?page=planung");
    expect(nav.getByRole("link", { name: "Handelsregister" })).toBeTruthy();
  });
  it("führt von der Fondsliste in den Fonds und hält beim Wechsel über den Umschalter den Bereich", async () => {
    alsSchmalesFenster();
    const zweiter = { ...fondsDaten.daten[0]!, id: "22222222-2222-4222-8222-222222222222", name: "Beispielfonds II" };
    spieleApi({
      "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } },
      [`/api/v1/fonds/${zweiter.id}/bewegungen`]: { koerper: { daten: [] } },
    });
    const nutzer = userEvent.setup();
    const { router } = rendereApp("/funds");
    await screen.findByRole("region", { name: "Fondsliste" });
    // Global ist „Fonds“ aktiv; ein Fonds führt auf seine Übersicht (Fonds und Portfolio sind ein Ziel).
    expect(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name: "Fonds" }).getAttribute("aria-current")).toBe("page");
    await nutzer.click(within(screen.getByRole("main")).getByRole("link", { name: "Beispielfonds I" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(url));
    const nav = within(await screen.findByRole("navigation", { name: "Hauptnavigation" }));
    await nutzer.click(nav.getByRole("link", { name: "Kapitalkonten" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/capital`));
    await waehleFonds("Beispielfonds II");
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${zweiter.id}/capital`));
    const kopf = within((await screen.findByRole("heading", { level: 1, name: "Kapitalkonten" })).closest("header")!);
    expect(await kopf.findByRole("link", { name: zweiter.name })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name: "Kapitalkonten" }).getAttribute("aria-current")).toBe("page");
  });
  it("zeigt beim direkten Aufruf einer Beteiligung den zugehörigen Fonds, nicht den zuletzt gemerkten", async () => {
    const zweiter = { ...fondsDaten.daten[0]!, id: "22222222-2222-4222-8222-222222222222", name: "Beispielfonds II" };
    localStorage.setItem("carraway.fonds", zweiter.id);
    spieleApi({ "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } } });
    rendereApp(`/investments/${beteiligungDaten.beteiligung.id}`);
    await screen.findByRole("heading", { name: beteiligungDaten.organisation.name, level: 1 });
    // Unternehmensakte: der Rückweg führt zur Liste der Firmen, der Kopf nennt den Fonds der Beteiligung, nicht den zuletzt gemerkten.
    const leiste = within(screen.getByRole("complementary", { name: "Seitenleiste" }));
    expect((await leiste.findByRole("link", { name: /Unternehmen/ })).getAttribute("href")).toBe("/companies");
    const kopf = within(screen.getByRole("heading", { level: 1 }).closest("header")!);
    expect(kopf.getByRole("link", { name: "Beispielfonds I" }).getAttribute("href")).toBe(`/funds/${FONDS_ID}`);
    expect(kopf.queryByRole("link", { name: "Beispielfonds II" })).toBeNull();
  });
  it.each([
    [`/reports/${BERICHT_ID}`, "reports"],
    [`/interest-runs/${ZL_ID}`, "interest-runs"],
  ])("nimmt beim Direktlink %s den Fonds aus den Detaildaten", async (pfad, liste) => {
    const zweiter = { ...fondsDaten.daten[0]!, id: "22222222-2222-4222-8222-222222222222", name: "Beispielfonds II" };
    localStorage.setItem("carraway.fonds", zweiter.id);
    spieleApi({
      "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } },
      [`/api/v1/fonds/${zweiter.id}/uebersicht`]: { koerper: uebersichtDaten },
    });
    const { router } = rendereApp(pfad);
    const nav = within(await screen.findByRole("navigation", { name: "Hauptnavigation" }));
    expect(await screen.findByRole("button", { name: "Beispielfonds I, Fonds auswählen" })).toBeTruthy();
    expect(nav.getByRole("link", { name: "Journal" }).getAttribute("href")).toBe(`/funds/${FONDS_ID}/journal`);
    await waehleFonds("Beispielfonds II");
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${zweiter.id}/${liste}`));
    expect(router.state.location.search).toEqual({});
  });
  it("bleibt auf den Berichtsvorlagen und wechselt den Fonds nur über den Umschalter der Leiste", async () => {
    const zweiter = { ...fondsDaten.daten[0]!, id: "22222222-2222-4222-8222-222222222222", name: "Beispielfonds II" };
    spieleApi({
      "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } },
      "/api/v1/resolution-templates": { koerper: { daten: [], platzhalter: [] } },
    });
    const { router } = rendereApp(`/reports/templates?fundId=${FONDS_ID}`);
    await screen.findByRole("button", { name: "Beispielfonds I, Fonds auswählen" });
    await waehleFonds("Beispielfonds II");
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${zweiter.id}/reports/templates`));
    expect(router.state.location.search).toEqual({});
    expect(within(screen.getByRole("main")).queryByRole("combobox", { name: "Fonds" })).toBeNull();
  });
  it("wechselt auf /decision-proposals den Fonds über die Auswahl der Seite (Dealflow, globale Leiste)", async () => {
    const zweiter = { ...fondsDaten.daten[0]!, id: "22222222-2222-4222-8222-222222222222", name: "Beispielfonds II" };
    spieleApi({
      "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } },
      "/api/v1/resolution-templates": { koerper: { daten: [], platzhalter: [] } },
    });
    const { router } = rendereApp(`/decision-proposals?fundId=${FONDS_ID}`);
    const auswahl = await within(await screen.findByRole("main")).findByRole<HTMLSelectElement>("combobox", { name: "Vorlage für" });
    expect(auswahl.value).toBe(FONDS_ID);
    await userEvent.selectOptions(auswahl, zweiter.id);
    await waitFor(() => expect(router.state.location.search).toEqual({ fondsId: zweiter.id }));
    expect(router.state.location.pathname).toBe("/decision-proposals");
  });

  it("ohne Fonds beginnt der Start mit Heute, auch wenn der zuletzt gewählte Fonds die Startseite ist", async () => {
    setzeStartseite(ICH_ID, "fonds");
    spieleApi({ "/api/v1/fonds": { koerper: { daten: [] } } });
    const { router } = rendereApp("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    expect(await screen.findByRole("heading", { level: 1, name: "Heute" })).toBeTruthy();
    setzeStartseite(ICH_ID, "heute");
  });
  it("klebt am Rand und scrollt für sich (Seitenleiste ist eine eigene Landmarke)", async () => {
    spieleApi();
    rendereApp(url);
    const leiste = await screen.findByRole("complementary", { name: "Seitenleiste" });
    expect(leiste.className).toContain("app-seitenleiste");
    expect(leiste.querySelector(".app-seitenleiste__mitte")).not.toBeNull();
  });

  it("Gruppen sind schlichte Überschriften: alle Einträge stehen immer da, ein alter gemerkter Zustand blendet nichts aus, genau ein Eintrag ist aktiv", async () => {
    localStorage.setItem(NAV_SCHLUESSEL, JSON.stringify({ schmal: false, eingeklappt: ["finanzen", "portfolio"] }));
    spieleApi();
    rendereApp(`/interest-runs`);
    const nav = await screen.findByRole("navigation", { name: "Hauptnavigation" });
    expect(within(nav).queryAllByRole("button", { expanded: false })).toEqual([]);
    expect(within(nav).getByRole("list", { name: "Finanzen" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Belege" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Zinsen" }).getAttribute("aria-current")).toBe("page");
    expect(nav.querySelectorAll('[aria-current="page"]').length).toBe(1);
  });
  it("schaltet auf die schmale Leiste um: nur Zeichen mit sofortigem Hinweis, per Tastatur bedienbar, gemerkt", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    const { unmount } = rendereApp(url);
    const umschalter = await screen.findByRole("button", { name: "Seitenleiste einklappen" });
    expect(umschalter.getAttribute("aria-expanded")).toBe("true");
    umschalter.focus();
    await nutzer.keyboard("{Enter}");
    const schmal = await screen.findByRole("button", { name: "Seitenleiste ausklappen" });
    expect(schmal.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("complementary", { name: "Seitenleiste" }).getAttribute("data-schmal")).toBe("ja");
    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    const eintrag = within(nav).getByRole("link", { name: "Unternehmen" });
    expect(eintrag.getAttribute("title")).toBeNull();
    expect(eintrag.getAttribute("data-hinweis")).toBe("Unternehmen (G U)");
    // Der Hinweis erscheint sofort bei Fokus, außerhalb des Scrollbereichs.
    eintrag.focus();
    expect((await screen.findByText("Unternehmen (G U)", { selector: ".app-hinweis" })).getAttribute("aria-hidden")).toBe("true");
    expect(JSON.parse(localStorage.getItem(NAV_SCHLUESSEL) ?? "{}").schmal).toBe(true);
    unmount();

    spieleApi();
    rendereApp(url);
    expect((await screen.findByRole("complementary", { name: "Seitenleiste" })).getAttribute("data-schmal")).toBe("ja");
  });

  it("Start (Entscheidung 532): Vorgabe Heute; wählbar Portfolioübersicht oder zuletzt gewählter Fonds, je Person auf diesem Gerät", async () => {
    const zweiter = { ...fondsDaten.daten[0]!, id: "22222222-2222-4222-8222-222222222222", name: "Beispielfonds II" };
    const antworten = { "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } } };
    spieleApi(antworten);
    const vorgabe = rendereApp("/");
    await waitFor(() => expect(vorgabe.router.state.location.pathname).toBe("/today"));
    vorgabe.unmount();

    setzeStartseite(ICH_ID, "portfolio");
    spieleApi(antworten);
    const portfolio = rendereApp("/");
    await waitFor(() => expect(portfolio.router.state.location.pathname).toBe("/portfolio"));
    portfolio.unmount();

    // Ohne gemerkten Fonds ist die Wahl „zuletzt gewählter Fonds“ nicht nutzbar: Heute.
    setzeStartseite(ICH_ID, "fonds");
    spieleApi(antworten);
    const ohne = rendereApp("/");
    await waitFor(() => expect(ohne.router.state.location.pathname).toBe("/today"));
    ohne.unmount();

    merkeFonds(FONDS_ID);
    spieleApi(antworten);
    const dann = rendereApp("/");
    await waitFor(() => expect(dann.router.state.location.pathname).toBe(url));
    expect(localStorage.getItem(`carraway.startseite.${ICH_ID}`)).toBe("fonds");
    dann.unmount();

    // Ohne Recht am Portfolio des gemerkten Fonds ebenfalls Heute, nicht dessen Einstellungen.
    spieleApi({ ...antworten, "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["kontakte"], bereicheJeFonds: { [FONDS_ID]: { kontakte: "bearbeiter" } } }) });
    const ohneRecht = rendereApp("/");
    await waitFor(() => expect(ohneRecht.router.state.location.pathname).toBe("/today"));
    setzeStartseite(ICH_ID, "heute");
    expect(localStorage.getItem(`carraway.startseite.${ICH_ID}`)).toBeNull();
  });

  it("Startseite in den Einstellungen wählen; ohne Bereich Portfolio führt die Wahl Portfolioübersicht auf Heute", async () => {
    spieleApi();
    const { unmount } = rendereApp("/settings/display");
    await userEvent.click(await screen.findByRole("button", { name: "Portfolioübersicht" }));
    expect(localStorage.getItem(`carraway.startseite.${ICH_ID}`)).toBe("portfolio");
    expect(screen.getByRole("button", { name: "Portfolioübersicht" }).getAttribute("aria-pressed")).toBe("true");
    unmount();

    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["kontakte"], bereicheJeFonds: { [FONDS_ID]: { kontakte: "bearbeiter" } } }) });
    const kontakte = rendereApp("/");
    await waitFor(() => expect(kontakte.router.state.location.pathname).toBe("/today"));
    setzeStartseite(ICH_ID, "heute");
  });

  it("der Umschalter führt von der Übersicht des Fonds auf die Übersicht über alle Fonds und zurück", async () => {
    spieleApi();
    const { router } = rendereApp(url);
    await waehleFonds("Alle Fonds");
    await waitFor(() => expect(router.state.location.pathname).toBe("/portfolio"));
    await waehleFonds("Beispielfonds I");
    await waitFor(() => expect(router.state.location.pathname).toBe(url));
  });

  it("Tastenfolge „g“ und Buchstabe springt zu einem Eintrag der Leiste; abschaltbar in den Einstellungen", async () => {
    alsSchmalesFenster();
    spieleApi();
    const { router } = rendereApp(url);
    const leiste = within(await screen.findByRole("navigation", { name: "Hauptnavigation" }));
    // Heute und Quartal stehen oben; die Leiste kennzeichnet die Tastenfolgen.
    const heute = leiste.getByRole("link", { name: "Heute" });
    expect(heute.getAttribute("aria-keyshortcuts")).toBe("g t");
    expect(heute.getAttribute("title")).toBe("Heute (G T)");
    expect(leiste.getByRole("link", { name: "Quartal" }).getAttribute("aria-keyshortcuts")).toBe("g q");
    expect(leiste.getAllByRole("link")[0]).toBe(heute);
    await userEvent.keyboard("gq");
    await waitFor(() => expect(router.state.location.pathname).toBe("/quarter"));
    await userEvent.keyboard("gt");
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    await router.navigate({ to: "/funds/$fundId", params: { fundId: FONDS_ID }, search: {} });
    await userEvent.keyboard("gb");
    await waitFor(() => expect(router.state.location.pathname).toBe(`${url}/valuation-round`));
    localStorage.setItem(`carraway.tastenfolgen.${ICH_ID}`, "aus");
    await userEvent.keyboard("gh");
    expect(router.state.location.pathname).toBe(`${url}/valuation-round`);
    localStorage.removeItem(`carraway.tastenfolgen.${ICH_ID}`);
  });

  it("die Fondswahl öffnet bei genau einem Fonds mit dem Bereich die Seite direkt", async () => {
    spieleApi();
    const { router } = rendereApp("/funds?page=planung");
    await waitFor(() => expect(router.state.location.pathname).toBe(`${url}/scenarios`));
  });
});

describe("Rahmen: Konto unten links", () => {
  it("öffnet nach oben ein Menü mit Sprache, Einstellungen und Abmelden; Verwaltung nur für globale Verwalter, kein Eintrag für Mailversand und API-Hilfe mehr", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    rendereApp(url);
    // Mit Bereichsleiste steht das Konto unten in der Leiste: nur die Initialen, der volle Name im Menü und im Namen des Knopfs.
    const knopf = await screen.findByRole("button", { name: "Kontomenü: Vera Beispiel" });
    expect(knopf.closest(".app-gebiete__fuss")).not.toBeNull();
    expect(knopf.textContent).not.toContain("Vera Beispiel");
    await nutzer.click(knopf);
    const menue = screen.getByRole("menu", { name: "Kontomenü" });
    expect(menue.parentElement?.className).toContain("cw-menue--oben");
    expect(within(menue).getByRole("menuitemradio", { name: "Deutsch" }).getAttribute("aria-checked")).toBe("true");
    expect(within(menue).getByRole("menuitemradio", { name: "English" }).getAttribute("aria-checked")).toBe("false");
    // Beide tragen die Herkunft mit, damit „Zurück“ in der Leiste zur Ausgangsseite führt.
    expect(within(menue).getByRole("menuitem", { name: "Einstellungen" }).getAttribute("href")).toBe(`/settings/notifications?back=${encodeURIComponent(url)}`);
    expect(within(menue).getByRole("menuitem", { name: "Verwaltung" }).getAttribute("href")).toBe(`/administration?back=${encodeURIComponent(url)}`);
    expect(within(menue).queryByRole("menuitem", { name: "API-Hilfe" })).toBeNull();
    expect(within(menue).queryByRole("menuitem", { name: "Mailversand" })).toBeNull();
    expect(within(menue).getAllByRole("menuitem").map((e) => e.textContent)).toEqual(["Einstellungen", "Verwaltung", "Hilfe", "Abmelden"]);
    expect(within(menue).getByRole("menuitem", { name: "Hilfe" }).getAttribute("href")).toBe(`/help?back=${encodeURIComponent(url)}`);
    expect(within(menue).getByRole("menuitem", { name: "Abmelden" })).toBeTruthy();
    expect(menue.textContent).toContain("Version 0.1");
  });

  it.each([
    ["Einstellungen", ["Konto", "Einstellungen", "Benachrichtigungen"]],
    ["Verwaltung", ["Konto", "Verwaltung", "Benutzer und Rechte"]],
  ])("führt aus dem Fonds in %s: Krümel nach der Heimat im Konto, Zurück zur Ausgangsseite", async (eintrag, kette) => {
    spieleApi();
    const nutzer = userEvent.setup();
    const { router } = rendereApp(url);
    await nutzer.click(await screen.findByRole("button", { name: /Kontomenü/ }));
    await nutzer.click(screen.getByRole("menuitem", { name: eintrag }));
    await screen.findByRole("heading", { level: 1, name: eintrag === "Verwaltung" ? "Benutzer und Rechte" : eintrag });
    const pfad = await screen.findByRole("navigation", { name: "Pfad" });
    await waitFor(() => expect(within(pfad).getAllByRole("listitem").map((k) => k.textContent)).toEqual(kette));
    // Alle Glieder außer dem letzten sind Links, außer „Konto“ (ein Menü, keine Seite).
    expect(within(pfad).getByRole("link", { name: kette[1] })).toBeTruthy();
    const zurueck = within(screen.getByRole("navigation", { name: "Hauptnavigation" }).closest("aside") ?? document.body).getByRole("link", { name: "Zurück" });
    expect(zurueck.getAttribute("href")).toBe(url);
    await nutzer.click(zurueck);
    await waitFor(() => expect(router.state.location.pathname).toBe(url));
  });

  it("Hilfe im Kontomenü: Tastaturkürzel und Hilfeseiten, Krümel im Konto, Zurück zur Ausgangsseite", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    const { router } = rendereApp(url);
    await nutzer.click(await screen.findByRole("button", { name: /Kontomenü/ }));
    await nutzer.click(screen.getByRole("menuitem", { name: "Hilfe" }));
    await screen.findByRole("heading", { level: 1, name: "Hilfe" });
    expect(screen.getByRole("heading", { level: 2, name: "Tastaturkürzel" })).toBeTruthy();
    expect(screen.getByText("Suche öffnen: Datensätze, Fonds, Orte und Befehle")).toBeTruthy();
    const pfad = screen.getByRole("navigation", { name: "Pfad" });
    await waitFor(() => expect(within(pfad).getAllByRole("listitem").map((k) => k.textContent)).toEqual(["Konto", "Hilfe"]));
    expect(screen.getByRole("link", { name: "Zurück" }).getAttribute("href")).toBe(url);
    // Die Hilfe zur Einrichtungsliste hängt an der Hilfe, mit Rückweg dorthin.
    await nutzer.click(within(screen.getByRole("main")).getByRole("link", { name: "Einrichtungsliste wieder öffnen" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/help/setup-list"));
    await waitFor(() => expect(within(screen.getByRole("navigation", { name: "Pfad" })).getAllByRole("listitem").map((k) => k.textContent)).toEqual(["Konto", "Hilfe", "Einrichtungsliste wieder öffnen"]));
    expect(screen.getByRole("link", { name: "Zurück" }).getAttribute("href")).toBe("/help");
  });

  it("wechselt die Sprache im Menü", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    rendereApp(url);
    await nutzer.click(await screen.findByRole("button", { name: /Kontomenü/ }));
    await nutzer.click(screen.getByRole("menuitemradio", { name: "English" }));
    await waitFor(() => expect(document.documentElement.lang).toBe("en"));
    expect(await screen.findByRole("navigation", { name: "Main navigation" })).toBeTruthy();
  });

  it("führt über das Menü zu den Einstellungen und schließt mit Escape", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter") });
    const nutzer = userEvent.setup();
    const { router } = rendereApp(url);
    await nutzer.click(await screen.findByRole("button", { name: /Kontomenü/ }));
    expect(screen.queryByRole("menuitem", { name: "Verwaltung" })).toBeNull();
    await nutzer.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    await nutzer.click(screen.getByRole("button", { name: /Kontomenü/ }));
    await nutzer.click(screen.getByRole("menuitem", { name: "Einstellungen" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/notifications"));
  });
});

describe("Rahmen: Kopfzeile", () => {
  it("zeigt den Pfad zur Seite und die Suche", async () => {
    spieleApi();
    rendereApp(`/funds/${FONDS_ID}/scenarios`);
    const pfad = await screen.findByRole("navigation", { name: "Pfad" });
    const eintraege = within(pfad).getAllByRole("listitem");
    await waitFor(() => expect(eintraege.map((e) => e.textContent)).toEqual(["Portfolio", "Planung"]));
    expect(within(pfad).getAllByRole("listitem").at(-1)!.getAttribute("aria-current")).toBe("page");
    const kopf = screen.getByRole("banner", { name: "Kopfzeile" });
    expect(within(kopf).getByRole("button", { name: /Suche/ })).toBeTruthy();
  });
  it("nennt die Gruppe im Pfad", async () => {
    spieleApi();
    rendereApp("/dealflow");
    const pfad = await screen.findByRole("navigation", { name: "Pfad" });
    expect(within(pfad).getAllByRole("listitem").map((e) => e.textContent)).toEqual(["Beziehungen", "Dealflow"]);
  });

  it("auf englisch: Pfad und Gruppen übersetzt", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi({ "/api/v1/me": { koerper: { ...ichDaten } } });
    rendereApp("/interest-runs");
    const pfad = await screen.findByRole("navigation", { name: "Path" });
    await waitFor(() => expect(within(pfad).getAllByRole("listitem").map((e) => e.textContent)).toEqual(["Funds and investors", "Finance", "Interest"]));
  });
});

describe("Rahmen: Bereiche des Fonds in der Seitenleiste", () => {
  it("zeigt auf allen Fondsseiten den Kopf über dem Bereich; ein Wechsel in der Leiste ist eine eigene Adresse", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    const { router } = rendereApp(url);
    const nav = within(await screen.findByRole("navigation", { name: "Hauptnavigation" }));
    expect(nav.getByRole("link", { name: "Übersicht" }).getAttribute("aria-current")).toBe("page");
    // Bereiche der Erweiterungen (ESG) gibt es nur im Build „Voll“ (ee/web/src/kern-tests/Rahmen.test.tsx).
    expect(nav.queryByRole("link", { name: "ESG" })).toBeNull();
    for (const [name, pfad] of [["Kennzahlenabfragen", `${url}/metrics`], ["Planung", `${url}/scenarios`], ["Bewertungen", `${url}/valuation-round`], ["Zielfonds", `${url}/target-funds`], ["Übersicht", url]] as const) {
      await nutzer.click(nav.getByRole("link", { name }));
      await waitFor(() => expect(router.state.location.pathname).toBe(pfad));
      await waitFor(() => expect(nav.getByRole("link", { name }).getAttribute("aria-current")).toBe("page"));
      const haupt = screen.getByRole("main");
      expect(within(haupt).getAllByRole("heading", { level: 1 })).toHaveLength(1);
    }
  });

  it("ohne Fonds im Mittelpunkt führt ein Bereich je Fonds auf die Fondswahl", async () => {
    alsSchmalesFenster();
    spieleApi();
    rendereApp("/dealflow");
    const nav = within(await screen.findByRole("navigation", { name: "Hauptnavigation" }));
    expect(nav.getByRole("link", { name: "Zielfonds" }).getAttribute("href")).toBe("/funds?page=zielfonds");
  });
});

describe("Rahmen: schmale Fenster", () => {
  beforeEach(() => alsSchmalesFenster());

  it("wechselt aus der Dealakte direkt zu einem anderen Bereich", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    rendereApp(`/deals/${DEAL_ID}`);
    await nutzer.click(await screen.findByRole("button", { name: "Menü öffnen" }));
    await nutzer.click(await screen.findByRole("button", { name: "Bereiche" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Portfolio" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Menü öffnen" }).getAttribute("aria-expanded")).toBe("false"));
    expect(await screen.findByRole("link", { name: /^Übersicht/, current: "page" })).toBeTruthy();
  });

  it("nennt nach dem Wechsel zu Investoren oder Buchhaltung den vollständigen Ort in der Kopfzeile", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    rendereApp(url);
    const menue = await screen.findByRole("button", { name: "Menü öffnen" });
    const pfad = within(await screen.findByRole("navigation", { name: "Pfad" }));

    for (const ort of ["Kapitalkonten", "Buchhaltung"]) {
      menue.focus();
      await nutzer.keyboard("{Enter}");
      const navigation = within(screen.getByRole("navigation", { name: "Hauptnavigation" }));
      const link = navigation.getByRole("link", { name: ort });
      link.focus();
      await nutzer.keyboard("{Enter}");
      await waitFor(() => {
        const aktuell = pfad.getByRole("listitem", { current: "page" });
        expect(aktuell.textContent).toBe(ort);
        expect(aktuell.getAttribute("title")).toBe(ort);
        expect(menue.getAttribute("aria-expanded")).toBe("false");
      });
    }
  });

  it("die Seitenleiste ist ein Menü: Knopf in der Kopfzeile öffnet und schließt sie, Escape schließt", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    rendereApp(url);
    const knopf = await screen.findByRole("button", { name: "Menü öffnen" });
    expect(knopf.getAttribute("aria-expanded")).toBe("false");
    const leiste = screen.getByRole("complementary", { name: "Seitenleiste" });
    expect(leiste.getAttribute("data-mobil-offen")).toBeNull();
    await nutzer.click(knopf);
    expect(screen.getByRole("dialog", { name: "Hauptnavigation" })).toBe(leiste);
    // Im Menü stehen oben der Fonds-Umschalter und darunter die Fachgebiete.
    expect(within(leiste).getByRole("button", { name: "Beispielfonds I, Fonds auswählen" })).toBeTruthy();
    expect(within(leiste).getByRole("list", { name: "Beziehungen" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menü schließen" }));
    await nutzer.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Kontomenü:/ }));
    await nutzer.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menü schließen" }));
    expect(leiste.getAttribute("data-mobil-offen")).toBe("ja");
    await nutzer.keyboard("{Escape}");
    expect(leiste.getAttribute("data-mobil-offen")).toBeNull();
    expect(document.activeElement).toBe(knopf);
  });

  it("der Fonds-Umschalter im Menü wechselt den Fonds und schließt das Menü", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    const { router } = rendereApp(url);
    await nutzer.click(await screen.findByRole("button", { name: "Menü öffnen" }));
    const leiste = screen.getByRole("dialog", { name: "Hauptnavigation" });
    await nutzer.click(within(leiste).getByRole("button", { name: "Beispielfonds I, Fonds auswählen" }));
    await nutzer.click(await screen.findByRole("menuitemradio", { name: "Alle Fonds" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/portfolio"));
    expect(leiste.getAttribute("data-mobil-offen")).toBeNull();
  });

  it("jede Navigation schließt das Menü", async () => {
    spieleApi();
    const nutzer = userEvent.setup();
    const { router } = rendereApp(url);
    await nutzer.click(await screen.findByRole("button", { name: "Menü öffnen" }));
    await nutzer.click(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name: "Zinsen" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/interest-runs`));
    expect(screen.getByRole("complementary", { name: "Seitenleiste" }).getAttribute("data-mobil-offen")).toBeNull();
  });
});
