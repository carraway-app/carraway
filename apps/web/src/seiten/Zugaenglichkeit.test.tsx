import { portfolioAnApi } from "@carraway/api/portfolio-vertrag";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { bewertungZeile, FONDS_ID, ICH_ID, ORG_A, rendereApp, spieleApi, wiedervorlageDaten } from "../test/hilfen";

/**
 * Zugänglichkeit mit axe-core in jsdom (Nacharbeiten 2). Geprüft werden die Regeln, die ohne Layout und Farben laufen: Namen von Schaltflächen und
 * Links müssen ihren sichtbaren Text enthalten, Landmarken müssen unterscheidbar sein, ARIA muss gültig sein. Kontrast und Überläufe misst der
 * Durchlauf im Browser (`scripts/abnahme/durchlauf.mjs`).
 */
const REGELN = ["label-content-name-mismatch", "landmark-unique", "aria-allowed-attr", "aria-valid-attr-value", "aria-required-children", "duplicate-id-aria", "button-name", "link-name", "label", "region"];

async function pruefe() {
  const ergebnis = await axe.run(document.body, { runOnly: { type: "rule", values: REGELN.filter((r) => r !== "region") }, resultTypes: ["violations"] });
  return ergebnis.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

describe("Zugänglichkeit (axe)", () => {
  for (const sprache of ["de", "en"] as const) {
    it(`Kontaktseite mit Kopfzeile ist in Ordnung (${sprache})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      spieleApi({
        "/api/v1/wiedervorlagen": { koerper: { daten: [{ ...wiedervorlageDaten, zustaendigId: ICH_ID, ueberfaellig: true }] } },
        "/api/v1/users/names": { koerper: { daten: [{ id: ICH_ID, name: "Vera Beispiel" }] } },
      });
      rendereApp("/contacts");
      await screen.findByRole("link", { name: /^(Wiedervorlagen|Follow-ups) \d/ });
      expect(await pruefe()).toEqual([]);
    });
  }

  for (const [sprache, thema] of [["de", "hell"], ["en", "dunkel"]] as const) {
    it(`Bewertungsarbeitsraum und Bogen sind zugänglich (${sprache}, ${thema})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      const entwurf = { ...bewertungZeile("bogen-1", "2026-09-30", "120.00", "entwurf"), freigaben: [], bewertungsfreigaben: 1,
        bogen: { policyVersion: 1, referenceValue: "120.00", proposedValue: "120.00", discountPercent: 0, answers: [], metrics: [], missing: [] } };
      spieleApi({
        [`/api/v1/funds/${FONDS_ID}/valuation-workspace`]: { koerper: portfolioAnApi({
          waehrung: "EUR", zeilen: [{ beteiligungId: "b1", organisation: "Beispiel", aktiv: true, entwurf, memoOffen: false }],
        }) },
        "/api/v1/valuation-policies": { koerper: [] },
      });
      rendereApp(`/funds/${FONDS_ID}/valuation-round?asOf=2026-09-30`);
      document.documentElement.dataset.theme = thema;
      try {
        await userEvent.click(await screen.findByRole("button", { name: /Bogen prüfen|Review sheet/ }));
        await screen.findByRole("dialog", { name: /Beispiel/ });
        expect(await pruefe()).toEqual([]);
      } finally {
        delete document.documentElement.dataset.theme;
      }
    });
  }

  for (const sprache of ["de", "en"] as const) {
    it(`Beteiligung mit Quartalsband und Kennzahlen ist in Ordnung (${sprache})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      spieleApi({
        [`/api/v1/funds/${FONDS_ID}/valuation-workspace`]: { koerper: portfolioAnApi({
          waehrung: "EUR", zeilen: [{ beteiligungId: "b1", organisation: "Beispiel", aktiv: true, abfrage: { id: "a1", status: "eingereicht" }, memoOffen: false }],
        }) },
      });
      rendereApp("/investments/b1?asOf=2026-09-30");
      await screen.findByRole("region", { name: /^(Quartal|Quarter) Q3 2026$/ });
      expect(await pruefe()).toEqual([]);
    });

    it(`Kennzahlen mit Diagrammen als Standard sind in Ordnung (${sprache})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      const istAm = (ende: string, wert: string) => ({
        periodeBeginn: `${ende.slice(0, 8)}01`, periodeEnde: ende, plan: null, forecast: null, abweichung: null,
        ist: { id: `i-${ende}`, wert, quelle: "intern", bestaetigtAm: "2026-10-05T10:00:00.000Z", kommentar: null },
      });
      const umsatz = {
        id: "d-umsatz", schluessel: "umsatz", katalogVersion: 1, bezeichnungDe: "Umsatz", bezeichnungEn: "Revenue", einheit: "EUR", typ: "betrag", kategorie: "finanzen",
        periodizitaet: "quartal", aggregation: "summe", pflicht: false, reihenfolge: 10, gueltigAb: "2020-01-01", gueltigBis: null, angefordert: false, verdichtung: null,
        punkte: [istAm("2026-06-30", "100000"), istAm("2026-09-30", "120000")],
      };
      spieleApi({ "/api/v1/beteiligungen/b1/kennzahlen": { koerper: { beteiligungId: "b1", fondsId: FONDS_ID, von: null, bis: null, stand: null, kennzahlen: [umsatz], offen: [], runway: null } } });
      rendereApp("/investments/b1?tab=kennzahlen");
      await screen.findByRole("region", { name: /^(Kennzahlen des Unternehmens|Company key figures)$/ });
      expect(await pruefe()).toEqual([]);
    });

    it(`Kapital mit Anteilen je Runde ist in Ordnung (${sprache})`, async () => {
      localStorage.setItem("carraway.sprache", sprache);
      spieleApi({});
      rendereApp("/investments/b1?tab=kapitaltabelle");
      await screen.findByRole("region", { name: /^(Anteile je Runde|Shares by round)$/ });
      expect(await pruefe()).toEqual([]);
    });
  }

  it("Organisationsseite ist in Ordnung", async () => {
    spieleApi({});
    rendereApp(`/organizations/${ORG_A}`);
    await screen.findByRole("heading", { level: 1 });
    expect(await pruefe()).toEqual([]);
  });
});
