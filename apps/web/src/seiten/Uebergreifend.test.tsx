import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FONDS_ID, alsRolle, fondsDaten, rendereApp, spieleApi } from "../test/hilfen";

const ZWEITER = "22222222-2222-4222-8222-222222222222";
const zeile = (stichtag: string) => ({ fondsId: FONDS_ID, fondsName: "Beispielfonds I", kurzname: "BF I", stichtag, anzahl: 3, entwuerfe: 1, freigegeben: 2 });

/** Listen über alle Fonds (Entscheidung 530): nur lesen, seitenweise, die Wahl eines Fonds führt auf die Seite je Fonds. */
describe("Listen über alle Fonds", () => {
  it("Bewertungen: Spalte Fonds führt auf die Liste im Fonds, weitere Seiten über den Cursor", async () => {
    const api = spieleApi({
      "/api/v1/valuations": (a) => ({
        koerper: a.query.get("cursor")
          ? { daten: [zeile("2026-03-31")], naechsterCursor: null, pendingValuations: [] }
          : { daten: [zeile("2026-06-30")], naechsterCursor: "c1", pendingValuations: [] },
      }),
    });
    rendereApp("/valuations");
    expect(await screen.findByRole("heading", { level: 1, name: "Bewertungen" })).toBeTruthy();
    const fonds = await screen.findAllByRole("link", { name: /Bewertungen von BF I/ });
    expect(fonds[0]!.getAttribute("href")).toContain(`/funds/${FONDS_ID}/valuation-round?`);
    await userEvent.click(screen.getByRole("button", { name: "Weitere laden" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: /Bewertungen von BF I/ })).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Weitere laden" })).toBeNull();
    const aufrufe = api.anfragen("GET", "/api/v1/valuations");
    expect(aufrufe.map((a) => a.query.get("cursor"))).toEqual([null, "c1"]);
    expect(aufrufe.every((a) => a.query.get("limit") === "50")).toBe(true);
  });

  it("der Zeilenklick auf eine Kennzahlenabfrage öffnet genau diese Abfrage", async () => {
    const id = "00000000-0000-4000-8000-0000000000a7";
    spieleApi({ "/api/v1/metrics/metric-requests": { koerper: { daten: [{ id, fondsId: FONDS_ID, fondsName: "Beispielfonds I", kurzname: "BF I", organisation: "Alpha Energie", beteiligungId: "b1", periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", faelligAm: "2026-10-31", status: "eingereicht", abgelaufen: false, erinnerung: null }], naechsterCursor: null } } });
    const { router } = rendereApp("/metric-requests");
    await userEvent.setup().click(await screen.findByRole("cell", { name: "BF I" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/metrics`));
    expect(router.state.location.search).toMatchObject({ abfrageId: id, stichtag: "2026-09-30" });
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("die Liste hat keine eigene Fondsauswahl: der Umschalter der Leiste führt auf die Seite im Fonds", async () => {
    spieleApi({ "/api/v1/metrics/metric-requests": { koerper: { daten: [], naechsterCursor: null } } });
    const { router } = rendereApp("/metric-requests");
    await screen.findByRole("heading", { level: 1, name: "Kennzahlenabfragen" });
    expect(within(screen.getByRole("main")).queryByRole("combobox", { name: "Fonds" })).toBeNull();
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: "Alle Fonds, Fonds auswählen" }));
    await nutzer.click(await screen.findByRole("menuitemradio", { name: "Beispielfonds I" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/metrics`));
  });

  it("Anlegen fragt zuerst nach dem Fonds und bietet nur Fonds mit Recht; danach folgt der Dialog des Fonds", async () => {
    const zweiter = { ...fondsDaten.daten[0]!, id: ZWEITER, name: "Beispielfonds II" };
    spieleApi({
      "/api/v1/me": alsRolle("bearbeiter", { bereicheJeFonds: { [FONDS_ID]: { berichte: "bearbeiter" }, [ZWEITER]: { berichte: "betrachter" } } }),
      "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } },
      "/api/v1/reports": { koerper: { data: [], nextCursor: null } },
    });
    rendereApp("/reports");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Bericht anlegen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Bericht anlegen" }));
    const auswahl = dialog.getByRole<HTMLSelectElement>("combobox", { name: "Fonds" });
    expect([...auswahl.options].map((o) => o.textContent)).toEqual(["Fonds wählen", "Beispielfonds I"]);
    await nutzer.selectOptions(auswahl, FONDS_ID);
    await nutzer.click(dialog.getByRole("button", { name: "Weiter" }));
    expect(await screen.findByLabelText("Stichtag (optional)")).toBeTruthy();
  });

  it("ohne Recht zum Anlegen gibt es keinen Knopf", async () => {
    spieleApi({ "/api/v1/me": alsRolle("betrachter"), "/api/v1/metrics/metric-requests": { koerper: { daten: [], naechsterCursor: null } } });
    rendereApp("/metric-requests");
    await screen.findByRole("heading", { level: 1, name: "Kennzahlenabfragen" });
    expect(screen.queryByRole("button", { name: "Kennzahlenabfrage anlegen" })).toBeNull();
  });

  it("Kennzahlenabfrage anlegen: Fonds, Unternehmen ohne laufende Abfrage, dann der Dialog des Fonds", async () => {
    const zeileFirma = (beteiligungId: string, organisation: string, abfrage: unknown) => ({ beteiligungId, organisation, angefordert: 0, angeforderteSchluessel: [], eingereicht: 0, bestaetigt: 0, fehlend: [], zuPruefen: [], abfrage });
    spieleApi({
      "/api/v1/metrics/metric-requests": { koerper: { daten: [], naechsterCursor: null } },
      [`/api/v1/fonds/${FONDS_ID}/kennzahlen/uebersicht`]: { koerper: {
        fondsId: FONDS_ID, periode: { beginn: "2026-07-01", ende: "2026-09-30", art: "quartal" },
        kennzahlen: [{ schluessel: "umsatz", bezeichnungDe: "Umsatz", bezeichnungEn: "Revenue" }],
        unternehmen: [zeileFirma("b1", "Alpha Energie", null), zeileFirma("b2", "Beta Medizin", { id: "a2", status: "offen", faelligAm: "2026-10-15", abgelaufen: false })],
        summe: { angefordert: 0, eingereicht: 0, bestaetigt: 0 },
      } },
      "/api/v1/kennzahlen/katalog": { koerper: { daten: [] } },
    });
    rendereApp("/metric-requests");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Kennzahlenabfrage anlegen" }));
    const fondsSchritt = within(await screen.findByRole("dialog", { name: "Kennzahlenabfrage anlegen" }));
    await nutzer.click(fondsSchritt.getByRole("button", { name: "Weiter" }));
    const firma = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Unternehmen" });
    await waitFor(() => expect([...firma.options].map((o) => o.textContent)).toEqual(["Unternehmen wählen", "Alpha Energie"]));
    await nutzer.selectOptions(firma, "b1");
    await nutzer.click(screen.getByRole("button", { name: "Weiter" }));
    // Der Dialog des Fonds, wie auf der Seite des Fonds.
    expect(await screen.findByRole("dialog", { name: "Abfrage anlegen" })).toBeTruthy();
  });

  it("Meldelauf anlegen ohne aktivierte Definition nennt den Grund und führt zu den Definitionen", async () => {
    spieleApi({
      "/api/v1/reporting-runs": { koerper: { data: [], nextCursor: null } },
      [`/api/v1/funds/${FONDS_ID}/reporting-definitions`]: { koerper: { data: [] } },
    });
    rendereApp("/filings");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Meldelauf anlegen" }));
    const fondsSchritt = within(await screen.findByRole("dialog", { name: "Meldelauf anlegen" }));
    await nutzer.click(fondsSchritt.getByRole("button", { name: "Weiter" }));
    const link = await screen.findByRole("link", { name: "Definitionen des Fonds" });
    expect(link.getAttribute("href")).toContain(`/funds/${FONDS_ID}/filings`);
  });
});
