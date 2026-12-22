import { letztesQuartalsende } from "../lib/kennzahlen";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { alsRolle, FONDS_ID, fondsDaten, rendereApp, spieleApi, feldImStichtagMenue, uebersichtDaten } from "../test/hilfen";

const uebersichtsAnfragen = (fetch: ReturnType<typeof spieleApi>) => fetch.mock.calls.map(([u]) => String(u)).filter((u) => new URL(u).pathname === `/api/v1/funds/${FONDS_ID}/overview`);

describe("Wissensstand nach Rechten (Stichtag-Menü)", () => {
  const bereiche = ["portfolio", "kennzahlen", "finanzen"];
  it.each([
    ["Bearbeiter im Bereich Finanzen", alsRolle("bearbeiter", { bereiche, bereicheJeFonds: { [FONDS_ID]: { portfolio: "bearbeiter", finanzen: "bearbeiter" } } }), true],
    ["Verwalter des Fonds", alsRolle("verwalter", { bereiche, bereicheJeFonds: { [FONDS_ID]: { portfolio: "verwalter", finanzen: "betrachter" } } }), true],
    ["Investment ohne Bereich Finanzen", alsRolle("bearbeiter", { bereiche: ["portfolio", "kennzahlen"], bereicheJeFonds: { [FONDS_ID]: { portfolio: "bearbeiter" } } }), false],
    ["Betrachter im Bereich Finanzen", alsRolle("betrachter", { bereiche, bereicheJeFonds: { [FONDS_ID]: { portfolio: "betrachter", finanzen: "betrachter" } } }), false],
  ])("%s: Wissensstand %s", async (_name, ich, sichtbar) => {
    spieleApi({ "/api/v1/me": ich });
    rendereApp(`/funds/${FONDS_ID}`);
    await screen.findByRole("heading", { level: 1, name: "Übersicht" });
    expect(await feldImStichtagMenue()).toBeTruthy();
    expect(screen.queryByLabelText("Wissensstand", { selector: "input" }) !== null).toBe(sichtbar);
  });
});

describe("Fondsrahmen", () => {
  it.each([
    ["metrics", "Kennzahlenabfragen"],
    ["scenarios", "Planung"],
    ["valuation-scenarios", "Planung"],
    ["reserves", "Planung"],
    ["interest", "Zinsen"],
    ["valuation-round", "Bewertungen"],
  ])("zeigt auf %s den Seitennamen und darunter den Fonds, ohne Kennzahlenreihe und zweite Spalte", async (bereich, seite) => {
    spieleApi();
    rendereApp(`/funds/${FONDS_ID}/${bereich}`);
    const haupt = await screen.findByRole("main");
    const titel = await within(haupt).findByRole("heading", { level: 1, name: seite });
    expect(within(titel.closest("header")!).getByRole("link", { name: "Beispielfonds I" }).getAttribute("href")).toBe(`/funds/${FONDS_ID}`);
    expect(within(haupt).getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(haupt.querySelector(".app-portfolio > .cw-kennzahlen")).toBeNull();
    expect(haupt.querySelector(".cw-inhalt")).toBeNull();
    // kein „zurück“-Link mehr zur Übersicht
    expect(within(haupt).queryByRole("link", { name: /Zum Portfolio|Zurück/ })).toBeNull();
    const nav = within(screen.getByRole("navigation", { name: "Hauptnavigation" }));
    expect(nav.getAllByRole("link").some((k) => k.getAttribute("aria-current") === "page")).toBe(true);
  });

  it("zeigt Stichtag und Wissensstand nur auf der Übersicht, den Stand nur dort", async () => {
    spieleApi();
    rendereApp(`/funds/${FONDS_ID}/scenarios`);
    const nutzer = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Planung" });
    expect(screen.queryByRole("button", { name: /^Stichtag:/ })).toBeNull();
    expect(document.querySelector(".app-meta-stand")).toBeNull();
    await nutzer.click(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name: "Übersicht" }));
    expect(await feldImStichtagMenue()).toBeTruthy();
    expect(document.querySelector(".app-meta-stand")).not.toBeNull();
  });

  it("fragt die Übersicht der Bewertungen mit demselben Stichtag ab wie die Seite", async () => {
    const fetch = spieleApi();
    rendereApp(`/funds/${FONDS_ID}/valuation-round?asOf=2024-06-30`);
    await screen.findByRole("heading", { level: 1, name: "Bewertungen" });
    const anfragen = uebersichtsAnfragen(fetch);
    expect(anfragen.length).toBeGreaterThan(0);
    expect(anfragen.every((u) => new URL(u).searchParams.get("asOf") === "2024-06-30")).toBe(true);
  });

  it("fragt Übersicht und Zinsen mit demselben Stichtag ab", async () => {
    const fetch = spieleApi();
    rendereApp(`/funds/${FONDS_ID}/interest?asOf=2026-06-30`);
    await screen.findByRole("table");
    const anfragen = uebersichtsAnfragen(fetch);
    expect(anfragen.length).toBeGreaterThan(0);
    expect(anfragen.every((u) => new URL(u).searchParams.get("asOf") === "2026-06-30")).toBe(true);
    const zinsen = fetch.mock.calls.map(([u]) => new URL(String(u))).filter((u) => u.pathname === `/api/v1/funds/${FONDS_ID}/interest`);
    expect(zinsen[0]!.searchParams.get("asOf")).toBe("2026-06-30");
  });

  it("fragt die Übersicht beim Wechsel zwischen den Bereichen nicht erneut ab", async () => {
    const fetch = spieleApi();
    rendereApp(`/funds/${FONDS_ID}`);
    const nutzer = userEvent.setup();
    await screen.findByRole("table");
    for (const name of ["Planung", "Kennzahlenabfragen", "Bewertungen", "Übersicht"]) {
      await nutzer.click(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name }));
      await waitFor(() => expect(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name }).getAttribute("aria-current")).toBe("page"));
      // Die Kennzahlenreihe des Fonds steht nur auf der Übersicht.
      await waitFor(() => expect(document.querySelector(".app-portfolio > .cw-kennzahlen") !== null).toBe(name === "Übersicht"));
    }
    expect(uebersichtsAnfragen(fetch)).toHaveLength(1);
  });

  it("zeigt Meldungen und Journal ohne den Rahmen", async () => {
    spieleApi();
    const { router } = rendereApp(`/funds/${FONDS_ID}/filings`);
    await screen.findAllByRole("heading", { level: 1 });
    expect(document.querySelector(".cw-kennzahlen")).toBeNull();
    await router.navigate({ to: "/funds/$fundId/journal", params: { fundId: FONDS_ID }, search: {} });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/journal`));
    await screen.findAllByRole("heading", { level: 1 });
    expect(document.querySelector(".cw-kennzahlen")).toBeNull();
  });

  it("Planung hat zwei Reiter mit eigener Adresse, die beim Scrollen stehen bleiben", async () => {
    spieleApi();
    const { router } = rendereApp(`/funds/${FONDS_ID}/scenarios`);
    const nutzer = userEvent.setup();
    const reiter = await screen.findByRole("tablist", { name: "Planung" });
    expect(reiter.closest(".cw-tabs--fest")).not.toBeNull();
    expect(within(reiter).getByRole("tab", { name: "Szenarien" }).getAttribute("aria-selected")).toBe("true");
    await nutzer.click(within(reiter).getByRole("tab", { name: "Reserven" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/reserves`));
    expect(within(screen.getByRole("navigation", { name: "Hauptnavigation" })).getByRole("link", { name: "Planung" }).getAttribute("aria-current")).toBe("page");
  });
});

describe("Überschrift im Fonds", () => {
  it.each([
    ["interest-runs", "Zinsen"],
    ["interest", "Zinsen"],
    ["filings", "Meldungen"],
    ["vouchers", "Belege"],
    ["capital", "Kapitalkonten"],
    ["journal", "Journal"],
  ])("%s: Überschrift „%s“, darunter der Fonds als Link", async (bereich, seite) => {
    spieleApi({ "/api/v1/vouchers": { koerper: { data: [] } } });
    rendereApp(`/funds/${FONDS_ID}/${bereich}`);
    const titel = await screen.findByRole("heading", { level: 1, name: seite });
    expect(within(titel.closest("header")!).getByRole("link", { name: "Beispielfonds I" })).toBeTruthy();
  });

  it("der Pfad nennt Zinsen nur einmal", async () => {
    spieleApi();
    rendereApp(`/funds/${FONDS_ID}/interest`);
    const pfad = await screen.findByRole("navigation", { name: "Pfad" });
    await waitFor(() => expect(within(pfad).getAllByText("Zinsen")).toHaveLength(1));
  });
});

describe("Kennzahlenreihe der Akte", () => {
  it("steht mit Quartalsband nur unter „Lage“", async () => {
    spieleApi();
    const { router } = rendereApp("/investments/b1");
    await waitFor(() => expect(document.querySelector(".app-seite > .cw-kennzahlen")).not.toBeNull());
    const { pathname } = router.state.location;
    await router.navigate({ to: pathname as never, search: (alt: Record<string, unknown>) => ({ ...alt, tab: "bewertung" }) as never });
    await waitFor(() => expect(document.querySelector(".app-seite > .cw-kennzahlen")).toBeNull());
    expect(document.querySelector(".app-quartalsband")).toBeNull();
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha Energie" })).toBeTruthy();
  });
});

describe("Hinweise ohne Kennzahlenreihe", () => {
  const leser = alsRolle("betrachter", { bereiche: ["portfolio", "kennzahlen"], bereicheJeFonds: { [FONDS_ID]: { portfolio: "betrachter", kennzahlen: "betrachter" } } });
  const nurLesen = /Schreibende Aktionen sind ausgeblendet/;

  it("bleiben auf einer Arbeitsseite des Fonds: veralteter Stand, unvollständige Zusagen, nur Lesen", async () => {
    spieleApi({
      "/api/v1/me": leser,
      "/api/v1/funds": { koerper: { ...fondsDaten, data: [{ ...fondsDaten.daten[0]!, zusagenVollstaendig: false, abgedeckt: "1", zeichnungskapital: "2" }] } },
      [`/api/v1/fonds/${FONDS_ID}/uebersicht`]: { koerper: { ...uebersichtDaten, snapshot: { berechnetAm: "2026-11-20T09:00:00.000Z", veraltet: true } } },
    });
    rendereApp(`/funds/${FONDS_ID}/metrics`);
    const stand = await screen.findByRole("region", { name: "Stand der Berechnung" });
    expect(await within(stand).findByText("Die gespeicherten Zahlen sind veraltet.")).toBeTruthy();
    expect(within(stand).getByText(nurLesen)).toBeTruthy();
    expect(stand.textContent).toContain("Zusagen");
    expect(document.querySelector(".app-portfolio > .cw-kennzahlen")).toBeNull();
  });

  it("bleiben in einem Reiter der Akte außerhalb von „Lage“: nur Lesen", async () => {
    spieleApi({ "/api/v1/me": leser });
    rendereApp("/investments/b1?tab=bewertung");
    expect((await screen.findAllByText(nurLesen)).length).toBeGreaterThan(0);
    expect(document.querySelector(".app-seite > .cw-kennzahlen")).toBeNull();
  });

  it("fragt ohne Wahl das letzte Quartalsende und behält den gewählten Stichtag beim Seitenwechsel in der Adresse", async () => {
    const fetch = spieleApi();
    const { router } = rendereApp(`/funds/${FONDS_ID}`);
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(uebersichtsAnfragen(fetch).length).toBeGreaterThan(0));
    expect(new URL(uebersichtsAnfragen(fetch)[0]!).searchParams.get("asOf")).toBe(letztesQuartalsende());
    await router.navigate({ to: "/funds/$fundId", params: { fundId: FONDS_ID }, search: { stichtag: "2025-06-30" } });
    for (const to of ["/funds/$fundId/interest", "/funds/$fundId/capital", "/funds/$fundId/reports"] as const) {
      await router.navigate({ to, params: { fundId: FONDS_ID }, search: {} });
      await waitFor(() => expect(router.state.location.search).toMatchObject({ stichtag: "2025-06-30" }));
    }
  });
});
