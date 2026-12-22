import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BET_ID, DEAL_ID, FONDS_ID, ORG_A, alsRolle, rendereApp, spieleApi } from "../test/hilfen";

/** Heute (Entscheidung 531): alle offenen Vorgänge als Eingang, Zähler in der Kopfzeile, leerer Zustand mit Einstiegen. Alle Daten sind erfunden. */

afterEach(() => { localStorage.removeItem("carraway.sprache"); vi.unstubAllGlobals(); });

const zeile = (id: string, angaben: Record<string, unknown>) => ({ id, title: id, titleEn: null, detail: null, date: "2026-09-30", overdue: false, fundId: FONDS_ID, fundName: "Fonds I", count: null, path: "/quarter", ...angaben });
const abschnitt = (source: string, ...rows: ReturnType<typeof zeile>[]) => ({ source, counted: true, truncated: false, rows });
const antwort = (...sections: ReturnType<typeof abschnitt>[]) => ({ "/api/v1/today": { koerper: { count: sections.flatMap((s) => s.rows).length, sections } } });

const bewertung = (id: string) => ({ id, beteiligungId: BET_ID, stichtag: "2026-09-30", wert: "150.00", methode: "letzte_runde", status: "entwurf", quelle: "manuell", begruendung: null, grundlage: null,
  erfasstVonName: "Berta Beispiel", erfasstAm: "2026-10-01T08:00:00.000Z", freigaben: [], entwurfUrheber: [], bewertungsfreigaben: 1, bewertungsrundeId: null, vorwert: null });
const freizugeben = () => zeile("w1", { title: "Alpha Energie", date: "2026-09-30", value: "150.00", previousValue: "100.00", currency: "EUR", investmentId: BET_ID, organizationId: ORG_A, path: `/funds/${FONDS_ID}/valuation-round?asOf=2026-09-30&freigabe=true` });
const rueckruf = () => zeile("a1", { title: "Rückruf vereinbaren", detail: "Alpha GmbH", date: "2026-03-01", overdue: true, fundId: null, fundName: null, path: `/organizations/${ORG_A}` });
const bewertungsApi = () => ({
  [`/api/v1/beteiligungen/${BET_ID}/bewertungen`]: { koerper: { daten: [bewertung("w1")] } },
  "POST /api/v1/bewertungen/w1/freigeben": { koerper: { ...bewertung("w1"), status: "freigegeben" } },
});

const liste = () => screen.findByRole("list", { name: "Offene Vorgänge" });
const eintraege = async () => within(await liste()).getAllByRole("button");

describe("Heute", () => {
  it("ordnet überfällige vor die übrigen nach Datum, zählt je Filter und zeigt den ersten Vorgang", async () => {
    spieleApi(antwort(abschnitt("valuations", freizugeben()), abschnitt("followUps", rueckruf()), abschnitt("dealInbox", zeile("eingang", { title: "", date: null, count: 2, path: "/dealflow" }))));
    rendereApp("/today");
    expect(await screen.findByRole("heading", { level: 1, name: "Heute" })).toBeTruthy();
    const alle = await eintraege();
    expect(alle.map((e) => e.getAttribute("data-eintrag"))).toEqual(["followUps:a1", "valuations:w1", "dealInbox:eingang"]);
    expect(alle[0]!.textContent).toContain("überfällig seit 01.03.2026");
    expect(alle[0]!.getAttribute("aria-current")).toBe("true");
    expect(alle[1]!.textContent).toContain("bisher");
    expect(alle[2]!.textContent).toContain("2 Deals ohne Zuständige");
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: "Freigaben 1" }));
    expect((await eintraege()).map((e) => e.getAttribute("data-eintrag"))).toEqual(["valuations:w1"]);
    await nutzer.click(screen.getByRole("button", { name: "Aufgaben 1" }));
    expect((await eintraege()).map((e) => e.getAttribute("data-eintrag"))).toEqual(["followUps:a1"]);
    expect(screen.getByRole("button", { name: "Alles 3" })).toBeTruthy();
  });

  it("wählt mit den Pfeilen, hält die Wahl in der Adresse und gibt mit F frei; danach rückt der nächste nach", async () => {
    let offen = true;
    const api = spieleApi({
      "/api/v1/today": () => ({ koerper: { count: offen ? 2 : 1, sections: [abschnitt("followUps", { ...rueckruf(), date: "2026-12-01", overdue: false }), abschnitt("valuations", ...(offen ? [freizugeben()] : []))] } }),
      ...bewertungsApi(),
      "POST /api/v1/bewertungen/w1/freigeben": () => { offen = false; return { koerper: { ...bewertung("w1"), status: "freigegeben" } }; },
    });
    const { router } = rendereApp("/today");
    const nutzer = userEvent.setup();
    expect((await eintraege())[0]!.getAttribute("data-eintrag")).toBe("valuations:w1");
    expect(await screen.findByRole("heading", { level: 2, name: "Alpha Energie prüfen" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Freigeben und weiter/ })).toBeTruthy();
    await nutzer.keyboard("{ArrowDown}");
    await waitFor(() => expect(router.state.location.search).toMatchObject({ eintrag: "followUps:a1" }));
    await nutzer.keyboard("{ArrowUp}");
    await waitFor(() => expect(router.state.location.search).toMatchObject({ eintrag: "valuations:w1" }));
    await screen.findByRole("button", { name: /Freigeben und weiter/ });
    await nutzer.keyboard("f");
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/bewertungen/w1/freigeben")).toHaveLength(1));
    expect(await screen.findByText("Alpha Energie: Freigabe erteilt.")).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toMatchObject({ eintrag: "followUps:a1" }));
    await waitFor(async () => expect(await eintraege()).toHaveLength(1));
  });

  it("schmal: nur die Liste; die Auswahl öffnet die Ansicht als Dialog, F ohne Wirkung", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const api = spieleApi({ ...antwort(abschnitt("valuations", freizugeben())), ...bewertungsApi() });
    rendereApp("/today");
    const nutzer = userEvent.setup();
    const [eintrag] = await eintraege();
    expect(screen.queryByRole("dialog")).toBeNull();
    await nutzer.click(eintrag!);
    const dialog = await screen.findByRole("dialog", { name: "Alpha Energie prüfen" });
    await within(dialog).findByRole("button", { name: "Freigeben und weiter" });
    await nutzer.keyboard("f");
    expect(api.anfragen("POST", "/api/v1/bewertungen/w1/freigeben")).toHaveLength(0);
    await nutzer.click(within(dialog).getByRole("button", { name: "Schließen" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("erledigt eine Wiedervorlage an Ort und Stelle und führt mit einer Aktion auf die Fachseite", async () => {
    const api = spieleApi({ ...antwort(abschnitt("followUps", rueckruf())), "POST /api/v1/aktivitaeten/a1/erledigt": { koerper: { id: "a1", dealId: null } } });
    rendereApp("/today");
    expect((await screen.findByRole("link", { name: "Öffnen: Rückruf vereinbaren" })).getAttribute("href")).toBe(`/organizations/${ORG_A}`);
    // Beschriftungen je Art.
    expect(screen.getByText("Fällig")).toBeTruthy();
    expect(screen.getByText("Bezug")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Erledigen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/aktivitaeten/a1/erledigt")).toHaveLength(1));
    expect(await screen.findByText("Rückruf vereinbaren: erledigt.")).toBeTruthy();
  });

  it("entscheidet einen Kapitalentwurf direkt: Z verwirft mit Grund, F gibt frei", async () => {
    const entwurf = { id: "e1", fundId: FONDS_ID, type: "fund_movement", status: "draft", referenceId: null, input: { type: "capital_call", valueDate: "2026-09-30", amount: "500.00" },
      valueDate: "2026-09-30", amount: "500.00", reviewedValues: { valueDate: "2026-09-30", amount: "500.00", allocations: [{ organizationId: "investor-1", amount: "500.00", investor: "Investor Am Park" }] },
      createdBy: "jemand-anderes", createdByName: "Berta Beispiel", draftAuthors: [], approvals: [], approvalsRequired: 1, recordedAt: "2026-10-01T08:00:00.000Z" };
    const basis = `/api/v1/funds/${FONDS_ID}/capital-drafts`;
    const api = spieleApi({
      ...antwort(abschnitt("capitalDrafts", zeile("e1", { title: "Fonds I", value: "500.00", currency: "EUR" }))),
      [basis]: { koerper: { drafts: [entwurf] } },
      [`POST ${basis}/e1/approve`]: { status: 201, koerper: { draft: {}, posted: true, posting: {} } },
    });
    rendereApp("/today");
    const nutzer = userEvent.setup();
    expect(await screen.findByText("Investor Am Park")).toBeTruthy();
    await nutzer.keyboard("z");
    const dialog = await screen.findByRole("dialog", { name: "Entwurf verwerfen" });
    await nutzer.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    expect(api.anfragen("POST", `${basis}/e1/approve`)).toHaveLength(0);
    await nutzer.keyboard("f");
    await waitFor(() => expect(api.anfragen("POST", `${basis}/e1/approve`)).toHaveLength(1));
  });

  it("erledigt eine Aufgabe an Ort und Stelle", async () => {
    const id = "00000000-0000-4000-8000-000000000078";
    const api = spieleApi({
      ...antwort(abschnitt("tasks", zeile(id, { title: "Unterlagen anfordern", date: null, path: "/follow-ups" }))),
      [`POST /api/v1/crm/tasks/${id}/complete`]: { koerper: { id } },
    });
    rendereApp("/today");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Erledigen" }));
    await waitFor(() => expect(api.aufrufe.filter((a) => a.methode === "POST" && a.pfad.includes(id))).toHaveLength(1));
    expect(await screen.findByText("Unterlagen anfordern: erledigt.")).toBeTruthy();
  });

  it("öffnet die Aufgaben eines Deals und hebt die ausgewählte Zeile hervor", async () => {
    const id = "00000000-0000-4000-8000-000000000077";
    const aufgabe = { id, titel: "Unterlagen anfordern", notiz: null, faellig: null, erledigtAm: null, zustaendigId: null, zustaendigName: null, organisation: null, person: null, deal: { id: DEAL_ID, titel: "Alpha, Wachstum" } };
    spieleApi({
      ...antwort(abschnitt("tasks", zeile(id, { title: aufgabe.titel, date: null, fundName: null, path: `/deals/${DEAL_ID}?tab=tasks&highlight=${id}` }))),
      "/api/v1/crm/tasks": { koerper: { daten: [{ ...aufgabe, id: "andere-aufgabe", titel: "Rückruf vereinbaren" }, aufgabe] } },
    });
    rendereApp("/today");
    await userEvent.setup().click(await screen.findByRole("link", { name: "Öffnen: Unterlagen anfordern" }));
    const aufgaben = await screen.findByRole("region", { name: "Aufgaben" });
    const zielzeile = (await within(aufgaben).findByText(aufgabe.titel)).closest("li");
    expect(zielzeile?.getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(zielzeile);
    expect(within(aufgaben).getByText("Rückruf vereinbaren").closest("li")?.hasAttribute("aria-current")).toBe(false);
  });

  it("Fristen im Quartal: Schritt, Fälligkeit in Tagen und Link auf das Quartal (Rückmeldung aus dem Bewertungstest)", async () => {
    const frist = (step: string, count: number, overdue: boolean) => zeile(`frist-${step}`, { title: "Fonds I", detail: step, date: "2026-10-15", overdue, count, path: "/quarter?asOf=2026-09-30" });
    spieleApi(antwort(abschnitt("deadlines", frist("data", -2, true), frist("valuation", 3, false))));
    const { router } = rendereApp("/today");
    const alle = await eintraege();
    expect(alle[0]!.textContent).toContain("Frist Daten · seit 2 Tagen überfällig");
    expect(alle[1]!.textContent).toContain("Frist Bewertung · fällig in 3 Tagen");
    await userEvent.setup().click(await screen.findByRole("link", { name: "Zum Quartal: Fonds I" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/quarter"));
  });

  it("Zinsläufe, Meldungen und Kennzahlen: verständliche Einträge mit dem Weg zur Fachseite", async () => {
    spieleApi(antwort(
      abschnitt("interestRuns", zeile("z1", { title: "Fonds I", detail: "approve", path: "/interest-runs/z1" })),
      abschnitt("filings", zeile("m1", { title: "Förderbericht", titleEn: "Funding report", detail: "2026-Q3", path: "/filings/m1" })),
      abschnitt("metrics", zeile("k1", { title: "Alpha Energie", detail: "2026-07-01/2026-09-30", count: 2, path: `/funds/${FONDS_ID}/metrics?requestId=00000000-0000-4000-8000-0000000000a1` })),
    ));
    const { router } = rendereApp("/today");
    const [zinslauf, meldung, kennzahlen] = await eintraege();
    expect(zinslauf!.textContent).toContain("Freizugeben");
    expect(meldung!.textContent).toContain("Förderbericht Q3 2026");
    await userEvent.setup().click(meldung!);
    // Der Fonds steht einmal, nicht noch einmal als Angabe.
    const ansicht = within((await screen.findByRole("heading", { level: 2, name: "Förderbericht Q3 2026" })).closest("section")!);
    expect(ansicht.getAllByText("Fonds I")).toHaveLength(1);
    expect(ansicht.getByText("Stichtag")).toBeTruthy();
    expect(kennzahlen!.textContent).toContain("Q3 2026 · 2 eingereichte Werte · Fonds I");
    const nutzer = userEvent.setup();
    await nutzer.click(kennzahlen!);
    await nutzer.click(await screen.findByRole("link", { name: "Zur Bestätigung: Alpha Energie" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/metrics`));
    // Die Prüfung der Abfrage öffnet sich direkt.
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("nennt einen erledigten Eintrag aus der Adresse und kürzt nicht stillschweigend", async () => {
    spieleApi({ "/api/v1/today": { koerper: { count: 1, sections: [{ ...abschnitt("followUps", rueckruf()), truncated: true }] } } });
    rendereApp("/today?entry=valuations%3Aweg");
    expect(await screen.findByText("Dieser Eintrag ist nicht mehr offen.")).toBeTruthy();
    expect(screen.getByText("Es gibt weitere Einträge. Je Art zeigt die Liste die ersten 50.")).toBeTruthy();
  });

  it("ohne offene Arbeit: leerer Zustand mit Einstiegen nach Rechten", async () => {
    spieleApi({ "/api/v1/today": { koerper: { count: 0, sections: [{ source: "followUps", counted: true, truncated: false, rows: [] }] } }, "/api/v1/me": alsRolle("betrachter") });
    rendereApp("/today");
    expect(await screen.findByText("Nichts offen")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Einstiege" })).toBeTruthy();
  });

  it("ist auf Englisch vollständig", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi();
    rendereApp("/today");
    expect(await screen.findByRole("heading", { level: 1, name: "Today" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "All 2" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Today: 2 open for me, 1 of them overdue" }).getAttribute("href")).toBe("/today");
  });
});
