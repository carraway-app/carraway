import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { BeteiligungDetail } from "../api/abfragen";
import { investiertReihe } from "../komponenten/akte/AktenZeitlinie";
import { ORG_A, rendereApp, spieleApi } from "../test/hilfen";

const url = `/companies/${ORG_A}`;
const verlauf = async () => within((await screen.findByRole("heading", { level: 2, name: "Verlauf" })).closest("section")!);
const marken = (v: Awaited<ReturnType<typeof verlauf>>) => within(v.getByRole("group", { name: /Ereignisse im Diagramm\. / }));
const gefragt = (api: ReturnType<typeof spieleApi>, teil: string) => api.aufrufe.some((a) => a.pfad.includes(teil));

describe("Verlauf in der Unternehmensakte", () => {
  it("zeigt unter Lage standardmäßig nur bedeutsame Arten; Protokoll und Dokumente laden erst beim Zuschalten", async () => {
    const api = spieleApi();
    rendereApp(url);
    const v = await verlauf();
    const arten = within(v.getByRole("group", { name: "Ereignisse im Diagramm" }));
    await waitFor(() => expect(arten.getByRole("button", { name: "Protokoll" })).toBeTruthy());
    for (const name of ["Zahlung", "Bewertung", "Runde"]) expect(arten.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("true");
    expect(arten.getByRole("button", { name: "Protokoll" }).getAttribute("aria-pressed")).toBe("false");
    expect(gefragt(api, "/changes")).toBe(false);
    await userEvent.setup().click(arten.getByRole("button", { name: "Protokoll" }));
    await waitFor(() => expect(gefragt(api, "/changes")).toBe(true));
  });

  it("zeigt Als Nächstes unter Lage, beim Wissensstand nicht", async () => {
    spieleApi();
    const { unmount } = rendereApp(url);
    await verlauf();
    expect(screen.getByRole("heading", { level: 2, name: "Als Nächstes" })).toBeTruthy();
    unmount();
    spieleApi();
    rendereApp(`${url}?knowledgeDate=2026-10-01T10:00:00.000Z`);
    await verlauf();
    expect(screen.queryByRole("heading", { level: 2, name: "Als Nächstes" })).toBeNull();
  });

  it("verbindet in der Chronik die Auswahl in Diagramm und Liste in beide Richtungen", async () => {
    spieleApi();
    rendereApp(`${url}?tab=timeline`);
    const nutzer = userEvent.setup();
    const v = await verlauf();
    const liste = within(await screen.findByRole("list", { name: "Chronik" }));
    const knoepfe = () => marken(v).getAllByRole("button");
    await waitFor(() => expect(knoepfe().length).toBeGreaterThan(1));
    await nutzer.click(knoepfe()[0]!);
    const hervorgehoben = () => liste.getAllByRole("listitem").filter((li) => li.getAttribute("aria-current") === "true");
    expect(hervorgehoben()).toHaveLength(1);
    expect(knoepfe()[0]!.getAttribute("aria-pressed")).toBe("true");

    const erster = liste.getAllByRole("listitem")[0]!;
    const titel = within(erster).getAllByRole("button")[0]!;
    await nutzer.click(titel);
    expect(erster.getAttribute("aria-current")).toBe("true");
    const karte = v.getByRole("region", { name: "Gewähltes Ereignis" });
    expect(karte.querySelector(".app-zeitlinie__karte-titel")?.textContent).toBe(titel.textContent);
  });
});

describe("Investierter Betrag als Bezugslinie", () => {
  const d = (kennzahl: string) => ({
    stichtag: "2026-09-30",
    kennzahlen: { investiert: { wert: kennzahl } },
    vorgaenge: [
      { art: "auszahlung", valuta: "2021-01-10", betrag: "100.10", ohneGeldfluss: false },
      { art: "auszahlung", valuta: "2022-03-01", betrag: "200.20", ohneGeldfluss: false },
      { art: "auszahlung", valuta: "2022-03-01", betrag: "50.00", ohneGeldfluss: true },
      { art: "auszahlung", valuta: "2027-01-01", betrag: "999.00", ohneGeldfluss: false },
    ],
  }) as unknown as BeteiligungDetail;

  it("summiert die Auszahlungen bis zum Stichtag als Treppe", () => {
    expect(investiertReihe(d("300.30")).map((p) => [p.datum, p.betrag])).toEqual([["2021-01-10", "100.10"], ["2022-03-01", "300.30"]]);
  });

  it("datiert eine abweichende Summe nicht auf den Einstieg, sondern nennt sie zum Stichtag", () => {
    expect(investiertReihe(d("400.00"))).toEqual([{ datum: "2026-09-30", wert: 400, betrag: "400.00" }]);
  });
});
