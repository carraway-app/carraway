import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FONDS_ID, rendereApp, spieleApi } from "../test/hilfen";

/** Ausgleich bei weiteren Closings (Issue #615). Alle Daten sind erfunden. */

const url = `/funds?fundId=${FONDS_ID}&tab=capital`;
const pfad = `/api/v1/funds/${FONDS_ID}/equalizations`;
const closing = (zusatz: object = {}) => ({
  id: "closing-2", effectiveDate: "2026-06-01", remark: null, reversed: false, equalizations: [], draftId: null, canEqualize: true, ...zusatz,
});
const gebucht = {
  id: "ausgleich-1", closingId: "closing-2", valueDate: "2026-06-15", amount: "334465.75", interest: { rate: "0.04", method: "act/365", since: null, to: "2026-06-01", basis: "calls" },
  remark: null, steps: [{ zeichen: "", bezeichnung: "Ausgeglichene Posten", wert: "2" }],
  investors: [
    { organizationId: "investor-1", investor: "Investor Am Park", capitalEqualization: "-200000.00", costEqualization: "-2000.00", equalizationInterest: "-679.45", payment: "-200679.45" },
    { organizationId: "investor-3", investor: "Investor Neu", capitalEqualization: "333333.33", costEqualization: "3333.33", equalizationInterest: "1132.42", payment: "334465.75" },
  ],
  reversed: null, reversalPending: false, canReverse: true, investorNotices: [], recordedAt: "2026-06-16T10:00:00.000Z",
};
const vorschau = {
  closing: { id: "closing-2", effectiveDate: "2026-06-01" }, amount: "334465.75", currency: "EUR",
  investors: [
    { organizationId: "investor-1", investor: "Investor Am Park", commitment: "6000000.00", capitalEqualization: "-200000.00", costEqualization: "-2000.00", equalizationInterest: "-679.45", payment: "-200679.45", agreedEqualization: null },
    { organizationId: "investor-3", investor: "Investor Neu", commitment: "5000000.00", capitalEqualization: "333333.33", costEqualization: "3333.33", equalizationInterest: "1132.42", payment: "334465.75", agreedEqualization: "334000.00" },
  ],
  equalizationEntries: [{ id: "abruf-1", type: "capital_call", valueDate: "2026-05-01", amount: "1000000.00", interestFormula: "31 / 365 × 0.04", investorEqualizations: [] }],
  steps: [{ zeichen: "=", bezeichnung: "Zahlungen", wert: "334465.75" }],
};

describe("Ausgleich bei weiteren Closings", () => {
  it("erscheint ohne weiteres Closing nicht", async () => {
    spieleApi();
    rendereApp(url);
    await screen.findByRole("region", { name: "Vergütung und Kosten" });
    expect(screen.queryByRole("region", { name: "Ausgleich bei weiteren Closings" })).toBeNull();
  });

  it("rechnet zuerst die Vorschau und legt dann mit derselben Eingabe einen Entwurf an", async () => {
    const api = spieleApi({
      [pfad]: { koerper: { currency: "EUR", closings: [closing()] } },
      [`POST ${pfad}/preview`]: { koerper: vorschau },
      [`POST ${pfad}`]: { status: 201, koerper: { draft: { id: "entwurf-1" } } },
    });
    rendereApp(url);
    const abschnitt = within(await screen.findByRole("region", { name: "Ausgleich bei weiteren Closings" }));
    expect(abschnitt.getByText("Noch nicht ausgeglichen")).toBeTruthy();
    const nutzer = userEvent.setup();
    await nutzer.click(abschnitt.getByRole("button", { name: "Ausgleich für das Closing vom 01.06.2026 erfassen" }));
    const dialog = within(await screen.findByRole("dialog"));
    await nutzer.type(dialog.getByLabelText(/Zinssatz in Prozent/), "4");
    await nutzer.click(dialog.getByRole("button", { name: "Vorschau rechnen" }));
    await waitFor(() => expect(api.anfragen("POST", `${pfad}/preview`)).toHaveLength(1));
    expect(api.anfragen("POST", `${pfad}/preview`)[0]!.koerper).toMatchObject({ closingId: "closing-2", interest: { rate: "0.040000", method: "act/365", to: "2026-06-01", basis: "calls" } });
    expect((await dialog.findAllByText("Investor Neu")).length).toBe(2);
    expect(dialog.getByText(/Am Closing vereinbarter Ausgleich/).textContent).toContain("334.000,00");
    expect(dialog.getByText("31 / 365 × 0.04")).toBeTruthy();
    expect(dialog.getByText(/Zahlungen der Nachzahlenden/).textContent).toContain("334.465,75");
    await nutzer.click(dialog.getByRole("button", { name: "Zur Freigabe vorlegen" }));
    await waitFor(() => expect(api.anfragen("POST", pfad)).toHaveLength(1));
    expect(api.anfragen("POST", pfad)[0]!.koerper).toMatchObject({ closingId: "closing-2", interest: { rate: "0.040000" } });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("zeigt einen gebuchten Ausgleich mit Rechenweg und legt ein Storno als Entwurf an", async () => {
    const api = spieleApi({
      [pfad]: { koerper: { currency: "EUR", closings: [closing({ canEqualize: false, equalizations: [gebucht] })] } },
      [`POST ${pfad}/ausgleich-1/reverse`]: { status: 201, koerper: { draft: { id: "entwurf-2" } } },
    });
    rendereApp(url);
    const abschnitt = within(await screen.findByRole("region", { name: "Ausgleich bei weiteren Closings" }));
    expect(abschnitt.getByText("Gebucht zum 15.06.2026")).toBeTruthy();
    const nutzer = userEvent.setup();
    await nutzer.click(abschnitt.getByRole("button", { name: "Rechenweg des Ausgleichs zum Closing vom 01.06.2026" }));
    const panel = within(await screen.findByRole("dialog"));
    expect(panel.getByText("Investor Neu")).toBeTruthy();
    expect(panel.getAllByText(/679,45/).length).toBeGreaterThan(0);
    await nutzer.click(panel.getByRole("button", { name: /Schließen/ }));
    await nutzer.click(abschnitt.getByRole("button", { name: "Ausgleich zum Closing vom 01.06.2026 stornieren" }));
    const storno = within(await screen.findByRole("dialog"));
    await nutzer.type(storno.getByLabelText(/Stornogrund/), "Satz falsch");
    await nutzer.click(storno.getByRole("button", { name: "Storno vorlegen" }));
    await waitFor(() => expect(api.anfragen("POST", `${pfad}/ausgleich-1/reverse`)).toHaveLength(1));
    expect(api.anfragen("POST", `${pfad}/ausgleich-1/reverse`)[0]!.koerper).toMatchObject({ reason: "Satz falsch" });
  });
});
