import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ORG_A, alsRolle, beteiligungDaten, rendereApp, spieleApi, unternehmensKopfDaten } from "../test/hilfen";

// Chronik der Position in der Unternehmensakte (Issue #616): Ereignisse aus den vorhandenen Abfragen, neueste zuerst, nach Art filterbar, nur mit Rechten.
const url = `/companies/${ORG_A}?tab=timeline`;
const eintraege = async () => within(await screen.findByRole("list", { name: "Chronik" })).getAllByRole("listitem");
const art = (li: HTMLElement) => li.querySelector(".app-zeitstrahl__kopf")?.textContent ?? "";

describe("Chronik", () => {
  it("führt Zahlungen, Bewertungen, Runden und Aktivitäten bis zum Stichtag zusammen, neueste zuerst, mit Filter und Links", async () => {
    spieleApi();
    rendereApp(url);
    expect(await screen.findByRole("heading", { level: 2, name: "Chronik" })).toBeTruthy();
    await waitFor(async () => expect((await eintraege()).some((li) => li.textContent?.includes("Erstes Gespräch"))).toBe(true));
    const liste = await eintraege();
    // 4 Vorgänge, 3 Bewertungen bis zum Stichtag (die nach dem Stichtag fehlt), 1 Runde, 1 Aktivität
    expect(liste).toHaveLength(9);
    expect(art(liste[0]!)).toContain("Bewertung");
    expect(art(liste[0]!)).toContain("30.09.2026");
    expect(art(liste[1]!)).toContain("Aktivität");
    expect(liste.some((li) => li.textContent?.includes("9.000.000"))).toBe(false);
    const storno = liste.find((li) => li.textContent?.includes("Falscher Betrag"))!;
    expect(storno.textContent).toContain("Storno");
    const runde = liste.find((li) => art(li).includes("Runde"))!;
    expect(within(runde).getByRole("link", { name: "Zur Runde" }).getAttribute("href")).toContain("roundId=r1");

    await userEvent.setup().selectOptions(screen.getByLabelText("Art"), "bewertung");
    expect(await eintraege()).toHaveLength(3);
  });

  it("zeigt ohne Recht an den Kontakten keine Aktivitäten und fragt sie nicht ab", async () => {
    const api = spieleApi({
      "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"] }),
      [`/api/v1/companies/${ORG_A}`]: { koerper: { ...unternehmensKopfDaten, kontakte: false } },
    });
    rendereApp(url);
    expect(await screen.findByRole("heading", { level: 2, name: "Chronik" })).toBeTruthy();
    const liste = await eintraege();
    expect(liste).toHaveLength(8);
    expect(liste.some((li) => art(li).includes("Aktivität"))).toBe(false);
    expect(api.aufrufe.some((a) => a.pfad.includes("activities") || a.pfad.includes("aktivitaeten"))).toBe(false);
    expect(api.aufrufe.some((a) => a.pfad.includes("/metrics"))).toBe(false);
    // Das Änderungsprotokoll verlangt alle Bereiche am Fonds.
    expect(api.aufrufe.some((a) => a.pfad.includes("/changes"))).toBe(false);
  });

  it("zeigt Schritte der Kennzahlen-Abfragen und das Änderungsprotokoll der Position ohne Werte (Issue #713)", async () => {
    const api = spieleApi({
      [`/api/v1/investments/${beteiligungDaten.beteiligung.id}/metrics/metric-requests`]: {
        koerper: { daten: [{ id: "00000000-0000-4000-8000-0000000000a1", periodeBeginn: "2026-04-01", periodeEnde: "2026-06-30", faelligAm: "2026-07-15", status: "bestaetigt", art: "kennzahlen", erstelltAm: "2026-07-01T08:00:00.000Z", eingereichtAm: "2026-07-10T08:00:00.000Z", bestaetigtAm: "2026-07-12T08:00:00.000Z", widerrufenAm: null }] },
      },
      "/api/v1/changes": {
        koerper: {
          data: [{ id: "00000000-0000-4000-8000-0000000000c1", at: "2026-08-03T09:00:00.000000Z", actor: "x", actorName: "Testperson", action: "anlegen", table: "vorgang", recordId: "00000000-0000-4000-8000-0000000000c2", fundId: null, before: null, after: { betrag: "geheim-123" } }],
          hasMore: false, nextCursor: "c",
        },
      },
    });
    rendereApp(url);
    await waitFor(async () => expect((await eintraege()).some((li) => li.textContent?.includes("Kennzahlen-Abfrage zum 30.06.2026 bestätigt"))).toBe(true));
    const liste = await eintraege();
    expect(liste.filter((li) => art(li).includes("Abfrage"))).toHaveLength(3);
    const zeile = liste.find((li) => art(li).includes("Protokoll"))!;
    expect(zeile.textContent).toContain("Angelegt: Transaktion");
    expect(zeile.textContent).toContain("Testperson");
    expect(zeile.textContent).not.toContain("geheim-123");
    const anfrage = api.aufrufe.find((a) => a.pfad === "/api/v1/changes")!;
    expect(anfrage.query.get("investmentId")).toBe(beteiligungDaten.beteiligung.id);
  });

  it("mit Wissensstand nur Zahlungen, Bewertungen und Runden, mit Hinweis", async () => {
    spieleApi({ [`/api/v1/beteiligungen/${beteiligungDaten.beteiligung.id}`]: { koerper: { ...beteiligungDaten, stand: "2026-10-01T10:00:00.000Z" } } });
    rendereApp(`${url}&stand=2026-10-01T10:00:00.000Z`);
    expect(await screen.findByText(/Mit Wissensstand zeigt die Chronik nur/)).toBeTruthy();
    const liste = await eintraege();
    expect(liste.some((li) => art(li).includes("Aktivität"))).toBe(false);
    expect(liste).toHaveLength(8);
  });
});
