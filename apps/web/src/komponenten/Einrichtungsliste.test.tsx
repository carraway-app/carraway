import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { alsRolle, rendereApp, spieleApi } from "../test/hilfen";
import { de } from "../i18n/de";
import { en } from "../i18n/en";

/**
 * Einrichtungsliste für Verwalter: Heimat ist Heute (Karte mit der Checkliste, Entscheidung 531), unten links in der Seitenleiste nur der Stand als Link
 * dorthin. Zustand vom Server, Abhängigkeiten, Ausblenden und Wiederöffnen. Alle Daten sind erfunden.
 */

type Zustand = "done" | "open" | "unavailable";
type Schritt = { id: string; state: Zustand; optional: boolean; reason?: string };
const schritt = (id: string, state: Zustand, extra: Partial<Schritt> = {}): Schritt => ({ id, state, optional: false, ...extra });

/** Ein neuer Mandant: nichts erledigt, Folgeschritte mit Grund nicht verfügbar. */
const neu = (): Schritt[] => [
  schritt("mail", "open"), schritt("fund", "open"), schritt("investment", "unavailable", { reason: "needs_fund" }),
  schritt("users", "open", { reason: "mail_missing" }), schritt("roles", "unavailable", { reason: "needs_fund" }),
  schritt("import", "open", { optional: true }), schritt("report", "unavailable", { optional: true, reason: "needs_fund" }),
];

let schritte: Schritt[] = neu();
let anzeige = { hiddenUntil: null as string | null, closed: false, welcomeSeen: true };
const stand = () => ({ steps: schritte, done: schritte.filter((s) => !s.optional && s.state === "done").length, total: 5, firstFundId: null, preferences: anzeige });

function api(extra: Parameters<typeof spieleApi>[0] = {}) {
  return spieleApi({
    "/api/v1/onboarding/status": () => ({ koerper: stand() }),
    "PUT /api/v1/onboarding/preferences": (a) => {
      const aktion = (a.koerper as { action: string }).action;
      if (aktion === "snooze") anzeige = { ...anzeige, hiddenUntil: new Date(Date.now() + 3 * 86_400_000).toISOString() };
      if (aktion === "close") anzeige = { ...anzeige, closed: true };
      if (aktion === "reopen") anzeige = { ...anzeige, closed: false, hiddenUntil: null };
      if (aktion === "welcome_seen") anzeige = { ...anzeige, welcomeSeen: true };
      return { koerper: anzeige };
    },
    ...extra,
  });
}

afterEach(() => {
  schritte = neu();
  anzeige = { hiddenUntil: null, closed: false, welcomeSeen: true };
  localStorage.removeItem("carraway.sprache");
});

const ausloeser = (fertig: number) => screen.findByRole("link", { name: de.onboarding.ausloeser(fertig, 5) });
const karte = async () => within(await screen.findByRole("region", { name: de.onboarding.titel }));

describe("Einrichtungsliste", () => {
  it("zeigt bei einem neuen Mandanten „0 von 5“, nennt den nächsten Schritt und erklärt gesperrte Schritte mit Grund und Sprung", async () => {
    api();
    rendereApp("/today");
    const liste = await karte();
    expect(screen.getAllByRole("progressbar", { name: de.onboarding.fortschritt(0, 5) }).length).toBeGreaterThan(0);
    const eintraege = liste.getAllByRole("listitem");
    expect(eintraege).toHaveLength(7);
    // Genau der erste offene Pflichtschritt ist hervorgehoben.
    expect(eintraege.filter((e) => e.getAttribute("aria-current") === "step")).toHaveLength(1);
    expect(within(eintraege[0]!).getByText(de.onboarding.schritte.mail!.titel)).toBeTruthy();
    expect(within(eintraege[0]!).getByRole("link", { name: de.onboarding.schritte.mail!.aktion }).getAttribute("href")).toContain("tab=mail");
    // Gesperrt: Grund statt Sprung.
    expect(within(eintraege[2]!).getByText(de.onboarding.gruende.needs_fund!)).toBeTruthy();
    expect(within(eintraege[2]!).queryByRole("link")).toBeNull();
    expect(within(eintraege[2]!).getByText(/nicht verfügbar/)).toBeTruthy();
    // Einladen ohne Mailserver: Hinweis mit Sprung zur Mail-Einrichtung, keine Sperre (vertraulicher Link bleibt möglich).
    expect(within(eintraege[3]!).getByText(de.onboarding.schritte.users!.mailMissing!)).toBeTruthy();
    expect(within(eintraege[3]!).getByRole("link", { name: de.onboarding.schritte.users!.mailEinrichten! }).getAttribute("href")).toContain("tab=mail");
    expect(within(eintraege[3]!).getByRole("link", { name: de.onboarding.schritte.users!.aktion })).toBeTruthy();
    // Optionale Schritte stehen getrennt.
    expect(screen.getByText(de.onboarding.optionalTitel)).toBeTruthy();
  });

  it("die Seitenleiste zeigt nur den Stand und führt auf Heute; dort steht die Liste genau einmal", async () => {
    api();
    const { router } = rendereApp("/contacts");
    const nutzer = userEvent.setup();
    expect(screen.queryByRole("region", { name: de.onboarding.titel })).toBeNull();
    await nutzer.click(await ausloeser(0));
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    expect(await screen.findAllByRole("region", { name: de.onboarding.titel })).toHaveLength(1);
  });

  it("erkennt eine Datenänderung nach dem Seitenwechsel, ohne neu zu laden", async () => {
    api();
    rendereApp("/today");
    const nutzer = userEvent.setup();
    const liste = await karte();
    // Der Fonds entsteht auf einer anderen Seite (Datenänderung am Server).
    schritte = schritte.map((s) => (s.id === "fund" ? { ...s, state: "done" as const } : s.id === "investment" ? { ...s, state: "open" as const, reason: undefined } : s));
    await nutzer.click(liste.getByRole("link", { name: de.onboarding.schritte.mail!.aktion }));
    expect(await ausloeser(1)).toBeTruthy();
    expect(screen.queryByRole("link", { name: de.onboarding.ausloeser(0, 5) })).toBeNull();
  });

  it("später erinnern blendet aus, das Kontomenü blendet wieder ein", async () => {
    const a = api();
    rendereApp("/today");
    const nutzer = userEvent.setup();
    await karte();
    await nutzer.click(screen.getByRole("button", { name: de.onboarding.spaeter }));
    await waitFor(() => expect(screen.queryByRole("region", { name: de.onboarding.titel })).toBeNull());
    expect(screen.queryByRole("link", { name: de.onboarding.ausloeser(0, 5) })).toBeNull();
    expect(a.anfragen("PUT", "/api/v1/onboarding/preferences")[0]!.koerper).toEqual({ action: "snooze" });
    await nutzer.click(await screen.findByRole("button", { name: new RegExp(de.konto.menue) }));
    await nutzer.click(await screen.findByRole("menuitem", { name: de.konto.einrichtungAnzeigen }));
    expect(await ausloeser(0)).toBeTruthy();
    expect(a.anfragen("PUT", "/api/v1/onboarding/preferences")[1]!.koerper).toEqual({ action: "reopen" });
  });

  it("endgültig schließen merkt sich die Wahl je Person", async () => {
    const a = api();
    rendereApp("/today");
    const nutzer = userEvent.setup();
    await karte();
    await nutzer.click(screen.getByRole("button", { name: de.onboarding.schliessen }));
    await waitFor(() => expect(screen.queryByRole("region", { name: de.onboarding.titel })).toBeNull());
    expect(a.anfragen("PUT", "/api/v1/onboarding/preferences")[0]!.koerper).toEqual({ action: "close" });
  });

  it("beim ersten Login begrüßt die Karte kurz, ohne etwas zu blockieren, und nur einmal", async () => {
    anzeige = { ...anzeige, welcomeSeen: false };
    const a = api();
    rendereApp("/today");
    const nutzer = userEvent.setup();
    expect(await screen.findByText(de.onboarding.willkommen.titel)).toBeTruthy();
    // Die Seite bleibt bedienbar, es gibt keinen modalen Dialog.
    expect(screen.queryByRole("dialog")).toBeNull();
    await nutzer.click(screen.getByRole("button", { name: de.onboarding.willkommen.start }));
    await waitFor(() => expect(screen.queryByText(de.onboarding.willkommen.titel)).toBeNull());
    expect(a.anfragen("PUT", "/api/v1/onboarding/preferences")[0]!.koerper).toEqual({ action: "welcome_seen" });
    expect(await karte()).toBeTruthy();
  });

  it("nur globale Verwalter sehen die Liste; andere Rollen rufen die Route nie auf", async () => {
    const a = api({ "/api/v1/me": alsRolle("bearbeiter") });
    rendereApp("/today");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: /Einrichtung ·/ })).toBeNull();
    expect(screen.queryByRole("region", { name: de.onboarding.titel })).toBeNull();
    expect(a.anfragen("GET", "/api/v1/onboarding/status")).toHaveLength(0);
  });

  it("alles erledigt: der Stand nennt den Abschluss", async () => {
    schritte = schritte.map((s) => (s.optional ? s : { ...s, state: "done" as const, reason: undefined }));
    api();
    rendereApp("/contacts");
    expect(await screen.findByRole("link", { name: de.onboarding.ausloeserFertig })).toBeTruthy();
  });

  it("verweist auf die Hilfe-Seite, die den Weg zum Wiederöffnen beschreibt", async () => {
    api();
    rendereApp("/today");
    const nutzer = userEvent.setup();
    await karte();
    await nutzer.click(await screen.findByRole("link", { name: de.onboarding.hilfeLink }));
    expect(await screen.findByRole("heading", { level: 1, name: de.onboarding.hilfe.titel })).toBeTruthy();
    expect(screen.getByText(de.onboarding.hilfe.schritte[1]!)).toBeTruthy();
    expect(de.onboarding.hilfe.schritte[1]).toContain(de.konto.einrichtungAnzeigen);
  });

  for (const sprache of ["de", "en"] as const) {
    it(`ist ohne axe-Verstöße und in der Sprache der Oberfläche (${sprache})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      api();
      rendereApp("/today");
      const t = sprache === "de" ? de : en;
      await screen.findByRole("region", { name: t.onboarding.titel });
      expect(screen.getAllByText(t.onboarding.schritte.mail!.titel).length).toBeGreaterThan(0);
      const regeln = ["label-content-name-mismatch", "aria-allowed-attr", "aria-valid-attr-value", "aria-required-children", "duplicate-id-aria", "button-name", "link-name", "label", "list", "listitem", "aria-hidden-focus", "nested-interactive"];
      const ergebnis = await axe.run(document.body, { runOnly: { type: "rule", values: regeln }, resultTypes: ["violations"] });
      expect(ergebnis.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
});
