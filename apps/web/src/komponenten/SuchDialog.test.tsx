import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { alsRolle, fehler, FONDS_ID, ORG_A, ORG_B, rendereApp, spieleApi } from "../test/hilfen";

const ZWEITER = "22222222-2222-4222-8222-222222222222";
/** Suchantwort mit Unternehmen im Portfolio: Alpha Energie in zwei Fonds, Beta Solar in einem. Alle Daten sind erfunden. */
const portfolioSuche = () => ({
  "/api/v1/suche": () => ({
    koerper: {
      q: "a",
      organisationen: [
        { id: ORG_A, name: "Alpha Energie", art: "unternehmen" },
        { id: ORG_B, name: "Beta Solar", art: "unternehmen" },
      ],
      personen: [],
      deals: [],
      dokumente: [],
      beteiligungen: [
        { id: "bet-a1", fondsId: FONDS_ID, fonds: { id: FONDS_ID, name: "Beispielfonds I", kurzname: "BF I" }, instrument: "offene_beteiligung", status: "aktiv", organisation: { id: ORG_A, name: "Alpha Energie", ort: null } },
        { id: "bet-a2", fondsId: ZWEITER, fonds: { id: ZWEITER, name: "Beispielfonds II", kurzname: "BF II" }, instrument: "darlehen", status: "aktiv", organisation: { id: ORG_A, name: "Alpha Energie", ort: null } },
        { id: "bet-b1", fondsId: FONDS_ID, fonds: { id: FONDS_ID, name: "Beispielfonds I", kurzname: "BF I" }, instrument: "offene_beteiligung", status: "aktiv", organisation: { id: ORG_B, name: "Beta Solar", ort: null } },
      ],
    },
  }),
});

describe("Globale Suche: Unternehmen im Portfolio", () => {
  const oeffneSuche = async (q: string) => {
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^Suchen/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Suche" }));
    await nutzer.type(dialog.getByRole("searchbox"), q);
    await dialog.findByRole("heading", { name: "Unternehmen im Portfolio" });
    return { dialog, nutzer };
  };
  const gruppe = (dialog: ReturnType<typeof within>, titel: string) => within(dialog.getByRole("heading", { name: titel }).closest("li")!);

  it("eine Beteiligung führt direkt dorthin; mehrere zeigen je Fonds eine Zeile und das Unternehmen, das nicht doppelt erscheint", async () => {
    spieleApi(portfolioSuche());
    const { router } = rendereApp("/contacts");
    const { dialog, nutzer } = await oeffneSuche("alpha");
    const portfolio = gruppe(dialog, "Unternehmen im Portfolio");
    expect(portfolio.getAllByRole("button").map((k) => k.textContent)).toEqual([
      "Alpha EnergieBeispielfonds I",
      "Alpha EnergieBeispielfonds II",
      "Alpha EnergieUnternehmen · Beispielfonds I, Beispielfonds II",
      "Beta SolarBeispielfonds I",
    ]);
    // Die Gruppen stehen in der festen Reihenfolge; Alpha Energie steht nicht noch einmal unter Organisationen, Beta Solar schon (eine Beteiligung).
    expect(dialog.getAllByRole("heading", { level: 3 })[0]!.textContent).toBe("Unternehmen im Portfolio");
    const organisationen = gruppe(dialog, "Organisationen").getAllByRole("button").map((k) => k.textContent ?? "");
    expect(organisationen.some((x) => x.startsWith("Beta Solar"))).toBe(true);
    expect(organisationen.some((x) => x.startsWith("Alpha Energie"))).toBe(false);
    await nutzer.click(portfolio.getByRole("button", { name: /^Beta Solar/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/companies/${ORG_B}`));
  });

  it("das Unternehmen selbst öffnet die Organisation", async () => {
    spieleApi(portfolioSuche());
    const { router } = rendereApp("/contacts");
    const { dialog, nutzer } = await oeffneSuche("alpha");
    await nutzer.click(gruppe(dialog, "Unternehmen im Portfolio").getByRole("button", { name: /Unternehmen · Beispielfonds I, Beispielfonds II/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/companies/${ORG_A}`));
  });

  it("ohne Recht Kontakte entfällt die Zeile des Unternehmens; jede Beteiligung bleibt mit ihrem Fonds", async () => {
    spieleApi({ ...portfolioSuche(), "/api/v1/me": alsRolle("betrachter", { bereiche: ["portfolio"] }) });
    rendereApp(`/funds/${FONDS_ID}`);
    const { dialog } = await oeffneSuche("alpha");
    expect(gruppe(dialog, "Unternehmen im Portfolio").getAllByRole("button").map((k) => k.textContent)).toEqual([
      "Alpha EnergieBeispielfonds I",
      "Alpha EnergieBeispielfonds II",
      "Beta SolarBeispielfonds I",
    ]);
  });
});

describe("Globale Suchpalette", () => {
  it("filtert Befehle sofort, nimmt nach Pfeilnavigation weiter Eingaben an und gibt den Fokus zurück", async () => {
    const api = spieleApi();
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    const ausloeser = await screen.findByRole("button", { name: /^Suchen/ });
    await nutzer.click(ausloeser);
    const dialog = within(await screen.findByRole("dialog", { name: "Suche" }));
    const feld = dialog.getByRole<HTMLInputElement>("searchbox", { name: "Suchbegriff" });
    expect(document.activeElement).toBe(feld);
    await dialog.findByRole("button", { name: "Heute" });

    await nutzer.keyboard("z");
    expect(dialog.queryByRole("button", { name: "Heute" })).toBeNull();
    expect(dialog.getByRole("button", { name: "Zu den Unternehmen" })).toBeTruthy();
    expect(api.anfragen("GET", "/api/v1/suche")).toHaveLength(0);

    await nutzer.keyboard("{ArrowDown}u");
    expect(document.activeElement).toBe(feld);
    expect(feld.value).toBe("zu");
    await nutzer.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Suche" })).toBeNull();
    expect(document.activeElement).toBe(ausloeser);
  });

  it("öffnet die Fondsverwaltung über den Kurznamen eines sichtbaren Fonds", async () => {
    spieleApi();
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^Suchen/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Suche" }));
    await nutzer.type(dialog.getByRole("searchbox"), "bf i");
    await nutzer.click(await dialog.findByRole("button", { name: /^Beispielfonds I.*BF I$/ }));
    // Fonds und Portfolio sind ein Ziel: der Treffer führt auf die Übersicht des Fonds
    expect((await within(await screen.findByRole("navigation", { name: "Hauptnavigation" })).findByRole("link", { name: "Übersicht" })).getAttribute("aria-current")).toBe("page");
  });

  it("entfernt alte Treffer sofort und überspringt Schnellaktionen nur bei Pfeilnavigation", async () => {
    const api = spieleApi({
      "/api/v1/suche": ({ query }) => ({
        koerper: {
          q: query.get("q"),
          organisationen: query.get("q") === "alp"
            ? [{ id: ORG_A, name: "Alpha Energie", art: "unternehmen", email: "info@alpha.example" }]
            : [],
          personen: [],
          deals: [],
          dokumente: [],
        },
      }),
    });
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    await screen.findByRole("grid", { name: "Unternehmen" });
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const dialog = within(await screen.findByRole("dialog", { name: "Suche" }));
    const feld = dialog.getByRole("searchbox", { name: "Suchbegriff" });
    await nutzer.type(feld, "alp");
    const treffer = await dialog.findByRole("button", { name: /^Alpha Energie/ });
    await nutzer.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(treffer);
    await nutzer.tab();
    expect(document.activeElement).toBe(dialog.getByRole("link", { name: "E-Mail an Alpha Energie" }));
    await nutzer.tab({ shift: true });
    await nutzer.keyboard("{ArrowUp}{Backspace}");
    expect(dialog.queryByRole("button", { name: /^Alpha Energie/ })).toBeNull();
    expect(api.anfragen("GET", "/api/v1/suche").map((a) => a.query.get("q"))).toEqual(["alp"]);
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/suche").map((a) => a.query.get("q"))).toEqual(["alp", "al"]));
  });
  it("unterscheidet kurze Eingaben, laufende Suche, Fehler und leere Ergebnisse", async () => {
    let versuch = 0;
    spieleApi({
      "/api/v1/suche": () => ++versuch === 1
        ? fehler(503, "DIENST_NICHT_VERFUEGBAR")
        : { koerper: { organisationen: [], personen: [], deals: [], dokumente: [] } },
    });
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^Suchen/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Suche" }));
    const feld = dialog.getByRole<HTMLInputElement>("searchbox");
    const status = await dialog.findByRole("status");
    await nutzer.type(feld, "q");
    expect(status.textContent).toContain("mindestens zwei Zeichen");
    await nutzer.type(feld, "xx");
    expect(status.textContent).toContain("Suche läuft");
    await nutzer.click(await dialog.findByRole("button", { name: "Suche wiederholen" }));
    expect(document.activeElement).toBe(feld);
    expect(feld.value).toBe("qxx");
    await waitFor(() => expect(status.textContent).toContain("Keine Treffer"));
    expect(versuch).toBe(2);
  });

  it("bietet keine Aktionen an: Import und Anlegen stehen sichtbar auf der Seite", async () => {
    spieleApi();
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^Suchen/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Suche" }));
    await dialog.findByRole("button", { name: "Beziehungen · Kontakte" });
    expect(dialog.queryByRole("button", { name: /^Kontakte importieren/ })).toBeNull();
    expect(dialog.queryByRole("button", { name: "Neues Unternehmen anlegen" })).toBeNull();
  });

  it("übergibt den Fokus an ein Zielformular und schließt bei Escape nur die obere Ebene", async () => {
    spieleApi();
    rendereApp("/contacts");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Neues Unternehmen" }));

    const formular = await screen.findByRole("dialog", { name: "Neue Organisation" });
    const feld = within(formular).getByRole("textbox", { name: /^Name/ });
    expect(document.activeElement).toBe(feld);
    expect(screen.queryByRole("dialog", { name: "Suche" })).toBeNull();

    await nutzer.keyboard("{Control>}k{/Control}");
    await screen.findByRole("dialog", { name: "Suche" });
    await nutzer.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Suche" })).toBeNull();
    expect(document.activeElement).toBe(feld);
    await nutzer.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Neue Organisation" })).toBeNull();
  });

});
