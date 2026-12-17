import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FONDS_ID, alsRolle, fehler, rendereApp, spieleApi } from "../test/hilfen";

/** Demo-Rollen des Rechtemodells (`packages/db/src/demo/zugaenge.ts`) als Antwort von `/me`. */
const NUR_KONTAKTE = alsRolle("bearbeiter", { bereiche: ["kontakte"], stufeOhneFonds: "bearbeiter" });
const CONTROLLING = alsRolle("bearbeiter", { bereiche: ["portfolio", "finanzen", "berichte", "meldewesen", "kennzahlen"] });

const TITEL = /^Kein Zugriff für Ihre Rolle$/;
const angefragt = (api: ReturnType<typeof spieleApi>, teil: string) => api.aufrufe.some((a) => a.pfad.includes(teil));
/**
 * Wie `angefragt`, aber ohne die eigenen Kontaktlisten (`/crm/listen` ohne `objekt`): Die Suche lädt sie nach dem ersten Zeichnen vor
 * (`waermeSuchdatenVor`), wenn die Rolle Kontakte lesen darf. Das gehört zum Bereich Kontakte, nicht zum gesperrten Bereich; ob die Anfrage vor oder
 * nach der Ansicht kommt, hängt nur vom Zeitpunkt ab.
 */
const bereichAngefragt = (api: ReturnType<typeof spieleApi>, teil: string) =>
  api.aufrufe.some((a) => a.pfad.includes(teil) && !(a.pfad === "/api/v1/crm/listen" && !a.query.has("objekt")));

/** Gemeinsame Erwartungen an die Ansicht: Überschrift der Ebene 1, Erklärung, Wege weiter, keine rohe Fehlermeldung, kein Wiederholen. */
async function erwarteKeinZugriff() {
  expect(await screen.findByRole("heading", { level: 1, name: TITEL })).toBeTruthy();
  expect(screen.queryByText("Das hat nicht geklappt.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Erneut versuchen" })).toBeNull();
  expect(screen.queryByText(/Dafür fehlt die Berechtigung/)).toBeNull();
}

describe("Ansicht „Kein Zugriff für Ihre Rolle“", () => {
  it.each([
    ["/portfolio", "/portfolio/dashboard"],
    ["/dealflow", "/crm/"],
    ["/dealflow?darstellung=liste", "/crm/"],
    ["/dealflow/analytics", "/dealflow/trichter"],
    ["/decision-proposals", "/beschlussvorlagen"],
    ["/import", "/imports"],
  ])("Nur Kontakte: %s zeigt die Ansicht und fragt den Bereich nicht an", async (pfad, anfrage) => {
    const api = spieleApi({ "/api/v1/me": NUR_KONTAKTE });
    rendereApp(pfad);
    await erwarteKeinZugriff();
    expect(bereichAngefragt(api, anfrage)).toBe(false);
  });

  it.each([
    ["/contacts"],
    ["/contacts?objekt=person"],
    ["/contacts/import"],
    ["/contacts/suggestions"],
    ["/register"],
    ["/dealflow"],
  ])("Controlling (ohne Kontakte und Dealflow): %s zeigt die Ansicht", async (pfad) => {
    const api = spieleApi({ "/api/v1/me": CONTROLLING });
    rendereApp(pfad);
    await erwarteKeinZugriff();
    expect(angefragt(api, "/api/v1/crm/")).toBe(false);
    expect(angefragt(api, "/api/v1/organisationen")).toBe(false);
  });

  it("nennt, was die Rolle öffnen kann: Links aus der Seitenleiste, nicht mehr", async () => {
    spieleApi({ "/api/v1/me": NUR_KONTAKTE });
    rendereApp("/portfolio");
    await erwarteKeinZugriff();
    const seite = screen.getByRole("heading", { level: 1, name: TITEL }).closest(".app-seite") as HTMLElement;
    expect(within(seite).getByRole("link", { name: /^Kontakte/ })).toBeTruthy();
    expect(within(seite).getByRole("link", { name: /^Heute/ })).toBeTruthy();
    expect(within(seite).queryByRole("link", { name: /^Dealflow/ })).toBeNull();
    expect(within(seite).queryByRole("link", { name: /^Portfolio/ })).toBeNull();
  });

  it("die Seitenleiste bleibt stehen", async () => {
    spieleApi({ "/api/v1/me": NUR_KONTAKTE });
    rendereApp("/dealflow/analytics");
    await erwarteKeinZugriff();
    expect(screen.getAllByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ }).length).toBeGreaterThan(0);
  });

  it("eine 403-Antwort der API zeigt dieselbe Ansicht statt der Fehleransicht", async () => {
    spieleApi({ "/api/v1/portfolio/dashboard": fehler(403, "forbidden") });
    rendereApp("/portfolio");
    await erwarteKeinZugriff();
  });

  it("Stammdaten eines Fonds (nur Kontakte): die Felder des Fonds gehören zum Portfolio und fehlen, es gibt keine 403-Anfrage", async () => {
    const api = spieleApi({ "/api/v1/me": NUR_KONTAKTE, [`/api/v1/funds/${FONDS_ID}/fields`]: fehler(403, "forbidden") });
    rendereApp(`/funds/${FONDS_ID}/settings`);
    expect((await screen.findAllByRole("region", { name: "Stammdaten" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("region", { name: "Felder" })).toBeNull();
    expect(screen.queryByText("Das hat nicht geklappt.")).toBeNull();
    expect(angefragt(api, "/fields")).toBe(false);
  });

  it("Stammdaten eines Fonds (Controlling mit Portfolio): die Felder stehen da", async () => {
    spieleApi({ "/api/v1/me": CONTROLLING });
    rendereApp(`/funds/${FONDS_ID}/settings`);
    expect(await screen.findByRole("region", { name: "Felder" })).toBeTruthy();
  });

  it("andere Fehler bleiben die Fehleransicht (ohne diese Ansicht)", async () => {
    spieleApi({ "/api/v1/portfolio/dashboard": fehler(500, "internal_error") });
    rendereApp("/portfolio");
    expect(await screen.findByText("Das hat nicht geklappt.")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: TITEL })).toBeNull();
  });

  it("wer den Bereich hat, sieht die Seite", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["dealflow"], stufeOhneFonds: "bearbeiter" }) });
    rendereApp("/dealflow");
    expect(await screen.findByRole("heading", { level: 1, name: /Dealflow/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: TITEL })).toBeNull();
  });
});
