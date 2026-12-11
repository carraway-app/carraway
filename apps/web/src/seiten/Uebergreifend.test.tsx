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
    const fonds = await screen.findAllByRole("link", { name: "BF I" });
    expect(fonds[0]!.getAttribute("href")).toBe(`/funds/${FONDS_ID}/valuation-round`);
    await userEvent.click(screen.getByRole("button", { name: "Weitere laden" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "BF I" })).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Weitere laden" })).toBeNull();
    const aufrufe = api.anfragen("GET", "/api/v1/valuations");
    expect(aufrufe.map((a) => a.query.get("cursor"))).toEqual([null, "c1"]);
    expect(aufrufe.every((a) => a.query.get("limit") === "50")).toBe(true);
  });

  it("die Auswahl des Fonds bietet nur Fonds mit dem Bereich der Liste und führt auf die Seite im Fonds", async () => {
    const zweiter = { ...fondsDaten.daten[0]!, id: ZWEITER, name: "Beispielfonds II" };
    spieleApi({
      "/api/v1/me": alsRolle("betrachter", {
        bereiche: ["portfolio", "kennzahlen"],
        rollen: [FONDS_ID, ZWEITER].map((fondsId) => ({ fondsId, rolle: "betrachter" })),
        bereicheJeFonds: { [FONDS_ID]: { kennzahlen: "betrachter" }, [ZWEITER]: { portfolio: "betrachter" } },
      }),
      "/api/v1/fonds": { koerper: { daten: [...fondsDaten.daten, zweiter] } },
      "/api/v1/metrics/metric-requests": { koerper: { daten: [], naechsterCursor: null } },
    });
    const { router } = rendereApp("/metric-requests");
    const auswahl = await within(await screen.findByRole("main")).findByRole<HTMLSelectElement>("combobox", { name: "Fonds" });
    await waitFor(() => expect([...auswahl.options].map((o) => o.textContent)).toEqual(["Alle Fonds", "Beispielfonds I"]));
    await userEvent.selectOptions(auswahl, FONDS_ID);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/metrics`));
  });
});
