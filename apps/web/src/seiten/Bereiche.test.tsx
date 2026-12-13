import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BET_ID, DEAL_ID, FONDS_ID, ORG_A, alsRolle, rendereApp, spieleApi, unternehmensKopfDaten, weitereAktion, alsSchmalesFenster } from "../test/hilfen";

/** Demo-Rollen des Rechtemodells (`packages/db/src/demo/zugaenge.ts`) als Antwort von `/me`. */
const NUR_KONTAKTE = alsRolle("bearbeiter", { bereiche: ["kontakte"], stufeOhneFonds: "bearbeiter" });
const CONTROLLING = alsRolle("bearbeiter", { bereiche: ["portfolio", "finanzen", "berichte", "meldewesen", "kennzahlen"] });

/** Ein Ort in der Leiste, ein Reiter oder eine Sprungmarke mit diesem Namen. */
const hatEintrag = (name: RegExp) => screen.queryAllByRole("link", { name }).length > 0 || screen.queryAllByRole("tab", { name }).length > 0;
/** Kopf der Unternehmensakte für eine Rolle ohne Portfolio: der Server liefert keine Positionen (Entscheidung 529). */
const KOPF_OHNE_POSITIONEN = { [`/api/v1/companies/${ORG_A}`]: { koerper: { ...unternehmensKopfDaten, beteiligungen: [] } } };
const angefragt = (api: ReturnType<typeof spieleApi>, teil: string) => api.aufrufe.some((a) => a.pfad.includes(teil));

describe("Bereiche in der Oberfläche", () => {
  it("Organisation (nur Kontakte): Deals, Beteiligungen, Runden und Dokumente fehlen, es gibt keine Anfrage und keinen 403", async () => {
    const api = spieleApi({ "/api/v1/me": NUR_KONTAKTE, ...KOPF_OHNE_POSITIONEN });
    rendereApp(`/organizations/${ORG_A}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    expect(hatEintrag(/^Kontakte/)).toBe(true);
    expect(hatEintrag(/^Aufgaben/)).toBe(true);
    // In der Unternehmensakte: ohne Portfolio keine Abschnitte Engagement, Runden und Anteile, Ablage.
    // In der Unternehmensakte: ohne Portfolio kein Abschnitt Engagement, keine Finanzierungsrunden und keine Dokumente der Firma. Handelsregister
    // (unter „Runden und Anteile“) und Verknüpft (in der Ablage) bleiben wie auf der Seite der Organisation.
    for (const name of [/^Engagement/, /^Deals/, /^Beteiligungen/, /^Finanzierungsrunden/, /^Dokumente/]) expect(hatEintrag(name), String(name)).toBe(false);
    // Ohne sichtbare Runden trägt der Abschnitt den Namen seines Inhalts.
    expect(hatEintrag(/^Runden und Anteile/)).toBe(false);
    expect(hatEintrag(/^Handelsregister/)).toBe(true);
    expect(angefragt(api, "/finanzierungsrunden")).toBe(false);
    expect(angefragt(api, "/meldedaten")).toBe(false);
    expect(angefragt(api, "/api/v1/documents")).toBe(false);
  });

  it("Organisation (nur Kontakte): ?tab=rounds zeigt keine Runden und fragt sie nicht an", async () => {
    const api = spieleApi({ "/api/v1/me": NUR_KONTAKTE, ...KOPF_OHNE_POSITIONEN });
    rendereApp(`/organizations/${ORG_A}?tab=rounds`);
    // Die frühere Adresse führt zum Abschnitt „Runden und Anteile“; dort steht ohne Portfolio nur das Handelsregister.
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    expect(hatEintrag(/^Finanzierungsrunden/)).toBe(false);
    expect(angefragt(api, "/finanzierungsrunden")).toBe(false);
  });

  it("Organisation bearbeiten (nur Kontakte): ohne Meldewesen keine Felder für Sitzland und Region, keine Meldedaten-Anfrage", async () => {
    const api = spieleApi({ "/api/v1/me": NUR_KONTAKTE });
    rendereApp(`/organizations/${ORG_A}`);
    await weitereAktion("Organisation bearbeiten");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Rechtsform")).toBeTruthy();
    expect(within(dialog).queryByLabelText(/Sitzland/)).toBeNull();
    expect(angefragt(api, "/meldedaten")).toBe(false);
  });

  it("Organisation mit allen Bereichen (globale Verwaltung) zeigt weiterhin alles", async () => {
    spieleApi();
    rendereApp(`/organizations/${ORG_A}`);
    await screen.findByRole("heading", { level: 1, name: "Alpha Energie" });
    // Abschnitte der Unternehmensakte (Deals und Beteiligungen unter Engagement, Dokumente in der Ablage).
    for (const name of [/^Kontakte und Zusammenarbeit/, /^Engagement/, /^Runden und Anteile/, /^Ablage/]) expect(hatEintrag(name)).toBe(true);
  });

  it("Beteiligung (Controlling): Dokumente, eigene Felder und Registerhinweise fehlen; Zinsen, Kennzahlen und Beleg bleiben", async () => {
    const api = spieleApi({ "/api/v1/me": CONTROLLING });
    const nutzer = userEvent.setup();
    rendereApp(`/investments/${BET_ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    expect(hatEintrag(/^Dokumente/)).toBe(false);
    expect(screen.queryByRole("link", { name: /Eigene Felder|Felder/ })).toBeNull();
    await nutzer.click(within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ })).getByRole("link", { name: /^Zahlungen/ }));
    expect(await screen.findByRole("tab", { name: /^Zinsen/ })).toBeTruthy();
    await nutzer.click(within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ })).getByRole("link", { name: /^Kennzahlen/ }));
    await waitFor(() => expect(within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ })).getByRole("link", { name: /^Kennzahlen/ }).getAttribute("aria-current")).toBe("page"));
    expect(angefragt(api, "/api/v1/documents")).toBe(false);
    await nutzer.click(await screen.findByRole("button", { name: /Weitere Aktionen/ }));
    expect(await screen.findByRole("menuitem", { name: "Beleg erzeugen" })).toBeTruthy();
  });

  it("Beteiligung (nur Portfolio): Zinsen, Kennzahlen, ESG, Quartalsbericht und Beleg fehlen", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"] }) });
    const nutzer = userEvent.setup();
    rendereApp(`/investments/${BET_ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    for (const name of [/^Dokumente/]) expect(hatEintrag(name)).toBe(false);
    await nutzer.click(within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ })).getByRole("link", { name: /^Zahlungen/ }));
    expect(await screen.findByRole("tab", { name: /^Transaktionen/ })).toBeTruthy();
    for (const name of [/^Zinsen/, /^Kennzahlen/, /^ESG/, /^Förder/]) expect(hatEintrag(name)).toBe(false);
    expect(screen.queryByRole("link", { name: /Quartalsbericht/ })).toBeNull();
    // Das erste Menü „Weitere Aktionen“ ist das des Seitenkopfs (die Instrumente in Zahlungen haben eigene).
    await nutzer.click((await screen.findAllByRole("button", { name: /Weitere Aktionen/ }))[0]!);
    expect(screen.queryByRole("menuitem", { name: "Beleg erzeugen" })).toBeNull();
  });

  it("Beteiligung (Portfolio ohne Dealflow): der Deal der Position ist kein Link, in der Leiste fehlt er unter Verknüpft", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"] }) });
    rendereApp(`/investments/${BET_ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Zum Deal/ })).toBeNull();
    expect(screen.queryAllByRole("link").some((l) => (l.getAttribute("href") ?? "").startsWith("/deals/"))).toBe(false);
  });

  it("Beteiligung (mit Dealflow): der Deal der Position bleibt ein Link", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio", "dealflow"] }) });
    rendereApp(`/investments/${BET_ID}`);
    expect(await screen.findByRole("link", { name: "Zum Deal: Alpha, Wachstum" })).toBeTruthy();
  });

  it("Deal (Dealflow ohne Kontakte): Aufgaben, Termine, Verknüpft, Dokumente und Seitenpanel fehlen", async () => {
    const api = spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["dealflow"], stufeOhneFonds: "bearbeiter" }) });
    rendereApp(`/deals/${DEAL_ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha, Wachstum" })).toBeTruthy();
    expect(hatEintrag(/^Kontakte/)).toBe(true);
    for (const name of [/^Aufgaben/, /^Termine/, /^Verknüpft/, /^Dokumente/]) expect(hatEintrag(name)).toBe(false);
    expect(angefragt(api, "/api/v1/crm/")).toBe(false);
  });

  it("Fonds (nur Portfolio): Kennzahlen, ESG und Zinsen fehlen in der Leiste", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"] }) });
    rendereApp(`/funds/${FONDS_ID}`);
    await screen.findByRole("heading", { level: 1, name: "Beispielfonds I" });
    const leiste = await screen.findByRole("navigation", { name: "Hauptnavigation" });
    expect(within(leiste).getByRole("link", { name: /Planung/ })).toBeTruthy();
    for (const name of [/Kennzahlen/, /ESG/, /Zinsen/]) expect(within(leiste).queryByRole("link", { name })).toBeNull();
  });

  it("Fonds (Controlling): Kennzahlen und Zinsen stehen in der Leiste", async () => {
    alsSchmalesFenster();
    spieleApi({ "/api/v1/me": CONTROLLING });
    rendereApp(`/funds/${FONDS_ID}`);
    await screen.findByRole("heading", { level: 1, name: "Beispielfonds I" });
    const leiste = await screen.findByRole("navigation", { name: "Hauptnavigation" });
    for (const name of [/Kennzahlen/, /Zinsen/]) expect(await within(leiste).findByRole("link", { name })).toBeTruthy();
  });

  it("Einstellungen (nur Portfolio): der Reiter Postfach fehlt, mit Kontakten ist er da", async () => {
    spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"] }) });
    const ohne = rendereApp("/settings/mailbox");
    expect(await screen.findByRole("tab", { name: /Sicherheit/ })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Postfach/ })).toBeNull();
    ohne.unmount();
    spieleApi({ "/api/v1/me": NUR_KONTAKTE });
    rendereApp("/settings/mailbox");
    expect(await screen.findByRole("tab", { name: /Postfach/ })).toBeTruthy();
  });
});
