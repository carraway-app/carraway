import { letztesQuartal, zeitraum } from "../lib/kennzahlen";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BET_ID, FONDS_ID, ORG_A, alsRolle, organisationDaten, rendereApp, spieleApi } from "../test/hilfen";

/** Kennzahlen der Portfoliounternehmen in der Oberfläche: Reiter an der Beteiligung, Seite am Fonds, Katalog in der Verwaltung. */

const schmal = (text: string | null) => (text ?? "").replace(/\s/g, " ");
const dialog = () => within(screen.getByRole("dialog"));

const def = (schluessel: string, de: string, en: string, typ: string, einheit: string, extra: Record<string, unknown> = {}) => ({
  id: `d-${schluessel}`,
  schluessel,
  katalogVersion: 1,
  bezeichnungDe: de,
  bezeichnungEn: en,
  einheit,
  typ,
  kategorie: "finanzen",
  periodizitaet: "quartal",
  aggregation: "summe",
  pflicht: false,
  reihenfolge: 10,
  gueltigAb: "2026-01-01",
  gueltigBis: null,
  ...extra,
});
const UMSATZ = def("umsatz", "Umsatz", "Revenue", "betrag", "EUR", { pflicht: true });
const EBITDA = def("ebitda", "EBITDA", "EBITDA", "betrag", "EUR", { reihenfolge: 20 });
const UNGC = def("esg_verstoesse_ungc", "Verstöße gegen UNGC", "Violations of UNGC", "ja_nein", "", { kategorie: "esg_governance", periodizitaet: "jahr", aggregation: "stand", reihenfolge: 140 });
const katalogDaten = { daten: [UMSATZ, EBITDA, UNGC] };

const wert = (id: string, w: string) => ({ id, wert: w, quelle: "intern", bestaetigtAm: "2026-10-05T10:00:00.000Z", kommentar: null });
const punkt = (beginn: string, ende: string, ist: string | null, plan: string | null, abw: { absolut: string; prozent: string | null } | null = null) => ({
  periodeBeginn: beginn,
  periodeEnde: ende,
  ist: ist ? wert(`i-${beginn}`, ist) : null,
  plan: plan ? wert(`p-${beginn}`, plan) : null,
  forecast: null,
  abweichung: abw ? { ...abw, schritte: [] } : null,
});

const reiheDaten = {
  beteiligungId: BET_ID,
  fondsId: FONDS_ID,
  von: "2025-01-01",
  bis: "2026-12-31",
  stand: null,
  kennzahlen: [
    {
      ...UMSATZ,
      angefordert: true,
      punkte: [punkt("2026-04-01", "2026-06-30", "1000000", "1000000", { absolut: "0", prozent: "0.00" }), punkt("2026-07-01", "2026-09-30", "1234567.89", "1300000", { absolut: "-65432.11", prozent: "-5.03" })],
      verdichtung: { wert: "2234567.89", schritte: [], zeitraeume: 2 },
    },
    {
      ...EBITDA,
      angefordert: false,
      punkte: [punkt("2026-07-01", "2026-09-30", "-80000", "-200000", { absolut: "120000", prozent: "60.00" })],
      verdichtung: null,
    },
    { ...UNGC, angefordert: true, punkte: [], verdichtung: null },
  ],
  offen: [
    { id: "o1", folge: 5, beteiligungId: BET_ID, definitionId: UMSATZ.id, periodeBeginn: "2026-10-01", periodeEnde: "2026-12-31", szenario: "ist", wert: "50.5", quelle: "intern", erfasstVon: "x", erfasstAm: "2026-11-01T10:00:00.000Z", status: "entwurf", kommentar: null, abfrageId: null, bestaetigtVon: null, bestaetigtAm: null, verworfenVon: null, verworfenAm: null, schluessel: "umsatz", bezeichnungDe: "Umsatz", bezeichnungEn: "Revenue", typ: "betrag" },
    { id: "o2", folge: 6, beteiligungId: BET_ID, definitionId: EBITDA.id, periodeBeginn: "2026-10-01", periodeEnde: "2026-12-31", szenario: "ist", wert: "10", quelle: "unternehmen", erfasstVon: "extern:a1", erfasstAm: "2026-11-02T10:00:00.000Z", status: "eingereicht", kommentar: null, abfrageId: "a1", bestaetigtVon: null, bestaetigtAm: null, verworfenVon: null, verworfenAm: null, schluessel: "ebitda", bezeichnungDe: "EBITDA", bezeichnungEn: "EBITDA", typ: "betrag" },
  ],
};

const kennzahlenAntworten = {
  "/api/v1/kennzahlen/katalog": { koerper: katalogDaten },
  [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: reiheDaten },
  [`/api/v1/fonds/${FONDS_ID}/kennzahlen/auswahl`]: { koerper: { daten: [{ schluessel: "umsatz", reihenfolge: 0, gueltig: true, definition: UMSATZ }, { schluessel: "esg_verstoesse_ungc", reihenfolge: 1, gueltig: true, definition: UNGC }] } },
};

afterEach(() => vi.unstubAllGlobals());

/** Budget, Kennzahlensatz und Auslesen stehen im Menü „⋯“ des Kennzahlenbereichs (nicht im Menü des Seitenkopfs). */
async function kennzahlenAktion(name: string | RegExp) {
  const bereich = await screen.findByRole("region", { name: "Kennzahlen des Unternehmens" });
  fireEvent.click(within(bereich).getByRole("button", { name: "Weitere Aktionen" }));
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

it("öffnet die Budgetfassung zur Bestätigung, wenn das Nachladen die Uploadmaske ausblendet", async () => {
  const basis = `/api/v1/investments/${BET_ID}/metrics/budgets`;
  const fassung = { id: "budget-1", title: "Budget 2027", version: 1, status: "draft", createdAt: "2026-12-01T10:00:00Z", reviewedAt: null };
  const wert = { key: "umsatz", nameDe: "Umsatz", nameEn: "Revenue", unit: "EUR", period: "2027-Q1", periodStart: "2027-01-01", periodEnd: "2027-03-31", value: "4200" };
  let angelegt = false;
  spieleApi({
    ...kennzahlenAntworten,
    [basis]: () => ({ koerper: { data: angelegt ? [{ ...fassung, count: 1, documentId: null, fileName: null }] : [] } }),
    [`POST ${basis}/preview`]: { koerper: { issues: [], values: [wert], digest: "d".repeat(64) } },
    [`POST ${basis}`]: () => { angelegt = true; return { status: 201, koerper: fassung }; },
    [`${basis}/${fassung.id}`]: { koerper: { ...fassung, values: [{ ...wert, id: "w1" }] } },
  });
  rendereApp(`/investments/${BET_ID}?view=metrics`);
  const nutzer = userEvent.setup();
  await kennzahlenAktion(/^Budget$/);
  const budget = within(await screen.findByRole("dialog", { name: "Budget" }));
  await nutzer.upload(await budget.findByLabelText("Budgetdatei"), new File(["Metric key,2027-Q1\numsatz,4200"], "Budget 2027.csv", { type: "text/csv" }));
  await nutzer.click(dialog().getByRole("button", { name: "Vorschau prüfen" }));
  await nutzer.click(await dialog().findByRole("button", { name: "Als Entwurf übernehmen" }));
  expect(await dialog().findByRole("button", { name: "Fassung bestätigen" })).toBeTruthy();
  expect(budget.getByRole("row", { name: /^Umsatz/ })).toBeTruthy();
});

it("zeigt Anzahl und Abweichungen des Kennzahlensatzes mit Suche und Filter", async () => {
  spieleApi({
    ...kennzahlenAntworten,
    [`/api/v1/investments/${BET_ID}/metrics/selection`]: { koerper: { standard: ["umsatz"], overrides: [{ key: "ebitda", included: true }] } },
  });
  rendereApp(`/investments/${BET_ID}?view=metrics`);
  const nutzer = userEvent.setup();
  await kennzahlenAktion("Kennzahlensatz");
  const satz = within(await screen.findByRole("dialog", { name: "Kennzahlensatz" }));
  expect(await satz.findByRole("heading", { name: "Kennzahlensatz" })).toBeTruthy();
  expect(await satz.findByText("2 angefordert · 1 Abweichung")).toBeTruthy();
  await nutzer.click(satz.getByRole("checkbox", { name: "Nur Abweichungen" }));
  expect(satz.queryByLabelText("Umsatz")).toBeNull();
  expect(satz.getByLabelText("EBITDA")).toBeTruthy();
  await nutzer.type(satz.getByRole("searchbox"), "Umsatz");
  expect(satz.getByText("Keine Kennzahlen für diesen Filter.")).toBeTruthy();
});

it("zeigt Katalogschwellen mit Bezugsperiode und Kennzahlname im Schwellenpanel", async () => {
  spieleApi({
    ...kennzahlenAntworten,
    [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: {
      ...reiheDaten,
      kennzahlen: reiheDaten.kennzahlen.map((r) => r.schluessel === "umsatz"
        ? { ...r, thresholds: { referencePeriod: "quarter", direction: "higher", warning: "400", critical: "350" } }
        : r),
    } },
  });
  rendereApp(`/investments/${BET_ID}?view=metrics`);
  const nutzer = userEvent.setup();
  await nutzer.click(await screen.findByRole("button", { name: "Schwellen für Umsatz" }));
  expect(dialog().getByRole("heading", { name: "Schwellen für Umsatz" })).toBeTruthy();
  expect(dialog().getByText(/Quartal.*Warnung 400.*Kritische Schwelle 350/)).toBeTruthy();
  await nutzer.selectOptions(dialog().getByLabelText("Schwellen"), "eigen");
  expect((dialog().getByLabelText("Bezugsperiode") as HTMLSelectElement).value).toBe("quarter");
});

it("zeigt den Runway als Bullet Graph mit Vorquartal und die Schwellen als Band im Diagramm", async () => {
  spieleApi({
    ...kennzahlenAntworten,
    [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: {
      ...reiheDaten,
      runway: { months: "8.40", asOfDate: "2026-09-30", unit: "EUR", calculation: "840000 ÷ ((100000 + 100000 + 100000) ÷ 3) = 8.40", sourceIds: [] },
      runwayPrevious: { months: "11.10", asOfDate: "2026-06-30", unit: "EUR", calculation: "", sourceIds: [] },
      kennzahlen: reiheDaten.kennzahlen.map((r) => r.schluessel === "umsatz"
        ? { ...r, thresholds: { direction: "higher", warning: "1200000", critical: "600000" } }
        : r),
    } },
  });
  rendereApp(`/investments/${BET_ID}?view=metrics`);
  const nutzer = userEvent.setup();
  const runway = await screen.findByRole("region", { name: "Runway" });
  expect(within(runway).getByText("8,4 Monate")).toBeTruthy();
  expect(within(runway).getByText(/▼ 2,7 Monate zum Vorquartal · Warnung/)).toBeTruthy();
  expect(within(runway).getByRole("img", { name: "Runway 8,4 Monate, Warnung. Vorquartal 11,1 Monate." })).toBeTruthy();
  await nutzer.click(screen.getByRole("button", { name: "Diagramme" }));
  await screen.findAllByRole("img", { name: /Zeiträume|Zeitraum/ });
  expect(document.querySelectorAll(".app-kz-band--warnung")).toHaveLength(1);
  expect(document.querySelectorAll(".app-kz-band--kritisch")).toHaveLength(1);
  expect(screen.getByText(/^Warnung 1,2/)).toBeTruthy();
});

it("verwendet die Runway-Schwellen des Fonds für Zone, Achse und Hilfetext", async () => {
  spieleApi({
    ...kennzahlenAntworten,
    [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: {
      ...reiheDaten,
      runway: { months: "9.50", asOfDate: "2026-09-30", unit: "EUR", calculation: "", sourceIds: [] },
      runwayPrevious: null,
      runwayThresholds: { warningMonths: 9, criticalMonths: 4 },
    } },
  });
  rendereApp(`/investments/${BET_ID}?view=metrics`);
  const runway = await screen.findByRole("region", { name: "Runway" });
  // Mit der Vorgabe 12 Monate wäre 9,5 eine Warnung; der Fonds warnt erst unter 9 Monaten.
  expect(within(runway).getByRole("img", { name: "Runway 9,5 Monate, Unauffällig." })).toBeTruthy();
  expect(within(runway).getByText("Zonen: unter 4 Monaten kritisch, 4 bis 9 Monate Warnung.")).toBeTruthy();
  expect(runway.querySelector(".app-runway__achse")!.textContent).toContain("9 Warnung");
});

it("nennt den offenen Runway ohne Kontostand und Monatswerte", async () => {
  spieleApi({ ...kennzahlenAntworten, [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: { ...reiheDaten, runway: null } } });
  rendereApp(`/investments/${BET_ID}?view=metrics`);
  const runway = await screen.findByRole("region", { name: "Runway" });
  expect(within(runway).getByText("Runway offen")).toBeTruthy();
});

afterEach(() => vi.useRealTimers());

describe("Beteiligung: Reiter Kennzahlen", () => {
  it("zeigt Werte je Zeitraum und Szenario, die Abweichung gegen den Plan mit Hervorhebung und die Verdichtung", async () => {
    spieleApi(kennzahlenAntworten);
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    const nutzer = userEvent.setup();
    // Standard sind die Diagramme; Werte je Zeitraum und Abweichungen stehen in der Tabelle.
    await nutzer.click(await screen.findByRole("button", { name: "Tabelle" }));
    const tabelle = await screen.findByRole("region", { name: "Kennzahlen des Unternehmens, Ist" });
    const kopf = within(tabelle).getAllByRole("columnheader").map((h) => h.textContent);
    expect(kopf).toEqual(expect.arrayContaining(["Kennzahl", "Q2 2026", "Q3 2026", "Gesamt im Zeitraum"]));
    const umsatz = within(tabelle).getByRole("row", { name: /Umsatz/ });
    expect(schmal(umsatz.textContent)).toContain("1.234.567,89 €");
    expect(schmal(umsatz.textContent)).toContain("Abweichung -65.432,11 € (-5,0 %)");
    expect(within(umsatz).getByText("angefordert")).toBeTruthy();
    expect(schmal(umsatz.textContent)).toContain("2.234.567,89 €"); // Verdichtung (Summe)
    // EBITDA: +60 % ist über der Schwelle und deshalb hervorgehoben, Umsatz Q3 (−5 %) nicht
    const abweichungen = [...tabelle.querySelectorAll(".app-kz-abw")];
    expect(abweichungen.filter((x) => x.classList.contains("app-kz-abw--stark")).map((x) => schmal(x.textContent))).toEqual([expect.stringContaining("+120.000,00 €")]);
    expect(screen.getByText(/ab 10 % hervorgehoben/)).toBeTruthy();
    // Szenario Plan: Planwerte ohne Abweichung
    await nutzer.click(screen.getByRole("button", { name: "Plan" }));
    const planTabelle = await screen.findByRole("region", { name: "Kennzahlen des Unternehmens, Plan" });
    expect(schmal(within(planTabelle).getByRole("row", { name: /Umsatz/ }).textContent)).toContain("1.300.000,00 €");
    expect(planTabelle.querySelector(".app-kz-abw")).toBeNull();
    // Forecast: nichts bestätigt
    await nutzer.click(screen.getByRole("button", { name: "Forecast" }));
    expect(within(await screen.findByRole("region", { name: "Kennzahlen des Unternehmens, Forecast" })).getAllByText("–").length).toBeGreaterThan(3);
  });

  it("Namensspalte hat in allen Szenarien dieselbe Struktur: gleiche Spaltenklasse, Tabellenklasse für die feste Breite, Einheit und Hinweis als eigene Einheiten", async () => {
    spieleApi(kennzahlenAntworten);
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Tabelle" }));
    for (const szenario of ["Ist", "Plan", "Forecast"]) {
      if (szenario !== "Ist") await nutzer.click(screen.getByRole("button", { name: szenario }));
      const tabelle = await screen.findByRole("region", { name: `Kennzahlen des Unternehmens, ${szenario}` });
      const kopf = within(tabelle).getByRole("columnheader", { name: "Kennzahl" });
      expect(kopf.classList.contains("app-kz-zeilenkopf")).toBe(true);
      expect(tabelle.querySelector("table")?.classList.contains("app-kz-tabelle")).toBe(true);
      const titel = within(within(tabelle).getByRole("row", { name: /Umsatz/ })).getByText("angefordert");
      // Name zuerst, Einheit und „angefordert“ folgen als eigene Spannen im selben Titel.
      expect(titel.classList.contains("app-kz-einheit")).toBe(true);
      expect(titel.parentElement?.classList.contains("app-kz-einheit")).toBe(false);
      expect(titel.parentElement?.textContent).toMatch(/^Umsatz \(EUR\) angefordert$/);
    }
  });

  it("öffnet mit Diagrammen samt Textfassung, Tabelle als Alternative; Ja/Nein ohne Diagramm; die Wahl bleibt gemerkt", async () => {
    spieleApi(kennzahlenAntworten);
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    const nutzer = userEvent.setup();
    const bilder = await screen.findAllByRole("img", { name: /Zeiträume|Zeitraum/ });
    expect(screen.getByRole("button", { name: "Diagramme" }).getAttribute("aria-pressed")).toBe("true");
    expect(bilder).toHaveLength(2); // Umsatz und EBITDA; die Ja/Nein-Kennzahl hat keines
    expect(bilder[0]!.getAttribute("aria-label")).toBe("Umsatz: 2 Zeiträume, von Q2 2026 bis Q3 2026. Dieselben Werte stehen in der Tabelle.");
    expect(document.querySelectorAll(".app-kz-linie--ist").length).toBe(2);
    expect(document.querySelectorAll(".app-kz-linie--plan").length).toBe(2);
    expect(screen.queryByRole("img", { name: /UNGC/ })).toBeNull();
    expect(screen.getByText("1 Kennzahl ohne Zahlenwert steht nur in der Tabelle.")).toBeTruthy();
    await nutzer.click(screen.getByRole("button", { name: "Tabelle zeigen" }));
    expect(await screen.findByRole("region", { name: /Kennzahlen des Unternehmens, Ist/ })).toBeTruthy();
    // Beim nächsten Öffnen steht dieselbe Person wieder in der Tabelle.
    cleanup();
    spieleApi(kennzahlenAntworten);
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    expect(await screen.findByRole("region", { name: /Kennzahlen des Unternehmens, Ist/ })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Zeiträume|Zeitraum/ })).toBeNull();
  });

  it("Englisch: Reiter, Szenarien, Bezeichnungen und Abweichung in englischer Schreibweise", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi(kennzahlenAntworten);
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Table" }));
    const tabelle = await screen.findByRole("region", { name: "Company key figures, Actual" });
    expect(within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ })).getByRole("link", { name: /^KPIs/ }).getAttribute("aria-current")).toBe("page");
    const umsatz = within(tabelle).getByRole("row", { name: /Revenue/ });
    expect(schmal(umsatz.textContent)).toContain("€1,234,567.89");
    expect(schmal(umsatz.textContent)).toContain("Deviation -€65,432.11 (-5.0%)");
    expect(screen.getByRole("button", { name: "Forecast" })).toBeTruthy();
  });

  it("der Abschnitt wechselt zwischen Lage und Kennzahlen über die Adresse", async () => {
    spieleApi(kennzahlenAntworten);
    const { router } = rendereApp(`/investments/${BET_ID}`);
    const nutzer = userEvent.setup();
    const leiste = within(await screen.findByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ }));
    expect(await leiste.findByRole("link", { name: "Lage" })).toBeTruthy();
    expect(leiste.getByRole("link", { name: "Lage" }).getAttribute("aria-current")).toBe("page");
    await nutzer.click(leiste.getByRole("link", { name: "Kennzahlen" }));
    expect(await screen.findByRole("region", { name: "Kennzahlen des Unternehmens" })).toBeTruthy();
    expect(router.state.location.search).toMatchObject({ tab: "kennzahlen" });
    await nutzer.click(leiste.getByRole("link", { name: "Lage" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Deal" })).toBeTruthy();
  });

  it("Erfassen: Dezimalkomma wird zum kanonischen Wert, Zeitraum und Szenario gehen an die API; Fehler stehen am Feld", async () => {
    const api = spieleApi({ ...kennzahlenAntworten, ...alsRoleAntwort(), [`POST /api/v1/beteiligungen/${BET_ID}/kennzahlen/werte`]: { status: 201, koerper: { id: "neu" } } });
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Wert erfassen" }));
    fireEvent.change(dialog().getByLabelText("Kennzahl"), { target: { value: "ebitda" } });
    fireEvent.change(dialog().getByLabelText("Zeitraum"), { target: { value: "quartal" } });
    fireEvent.change(dialog().getByLabelText("Jahr"), { target: { value: "2026" } });
    fireEvent.change(dialog().getByLabelText("Nummer"), { target: { value: "3" } });
    fireEvent.change(dialog().getByLabelText("Szenario"), { target: { value: "plan" } });
    // erst ungültig: drei Nachkommastellen
    fireEvent.change(dialog().getByLabelText("Wert"), { target: { value: "12,345" } });
    await nutzer.click(dialog().getByRole("button", { name: "Speichern" }));
    expect(await dialog().findByText("Betrag mit Dezimalkomma, z. B. 1234,56")).toBeTruthy();
    expect(api.anfragen("POST", `/api/v1/beteiligungen/${BET_ID}/kennzahlen/werte`)).toHaveLength(0);
    fireEvent.change(dialog().getByLabelText("Wert"), { target: { value: "-1.250,5" } });
    await nutzer.click(dialog().getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(api.anfragen("POST", `/api/v1/beteiligungen/${BET_ID}/kennzahlen/werte`)).toHaveLength(1));
    expect(api.anfragen("POST", `/api/v1/beteiligungen/${BET_ID}/kennzahlen/werte`)[0]!.koerper).toEqual({ schluessel: "ebitda", periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", szenario: "plan", wert: "-1250.5" });
  });

  it("Prüfen: bestätigen und verwerfen offener Werte; Werte aus dem Link lassen sich nur ansehen, intern erfasste ändern; Betrachter sehen keine Knöpfe", async () => {
    const api = spieleApi({
      ...kennzahlenAntworten,
      ...alsRoleAntwort(),
      "POST /api/v1/kennzahlen/werte/o1/bestaetigen": { koerper: { id: "o1", status: "bestaetigt" } },
      "POST /api/v1/kennzahlen/werte/o2/verwerfen": { koerper: { id: "o2" } },
      "PATCH /api/v1/kennzahlen/werte/o1": { koerper: { id: "o1" } },
    });
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    const nutzer = userEvent.setup();
    const offen = within(await screen.findByRole("region", { name: "Offene Kennzahlenwerte" }));
    const zeile1 = offen.getByRole("row", { name: /Umsatz/ });
    expect(zeile1.textContent).toContain("Intern");
    expect(zeile1.textContent).toContain("Entwurf");
    const zeile2 = offen.getByRole("row", { name: /EBITDA/ });
    expect(zeile2.textContent).toContain("Unternehmen (Link)");
    expect(zeile2.textContent).toContain("Eingereicht");
    expect(within(zeile2).queryByRole("button", { name: /ändern/i })).toBeNull(); // Werte aus dem Link ändert niemand
    await nutzer.click(within(zeile1).getByRole("button", { name: "Umsatz Q4 2026 bestätigen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/werte/o1/bestaetigen")).toHaveLength(1));
    await nutzer.click(within(zeile2).getByRole("button", { name: "EBITDA Q4 2026 verwerfen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/werte/o2/verwerfen")).toHaveLength(1));
    // Ändern: Wert mit Komma vorbelegt, Speichern sendet den kanonischen Wert
    await nutzer.click(within(zeile1).getByRole("button", { name: "Umsatz Q4 2026 ändern" }));
    expect((dialog().getByLabelText("Wert") as HTMLInputElement).value).toBe("50,5");
    fireEvent.change(dialog().getByLabelText("Wert"), { target: { value: "51" } });
    await nutzer.click(dialog().getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(api.anfragen("PATCH", "/api/v1/kennzahlen/werte/o1")).toHaveLength(1));
    expect(api.anfragen("PATCH", "/api/v1/kennzahlen/werte/o1")[0]!.koerper).toEqual({ wert: "51", kommentar: null });
  });

  it("Betrachter: lesen ja, Wert erfassen, Bestätigen und Ändern nein", async () => {
    spieleApi({ ...kennzahlenAntworten, "/api/v1/me": alsRolle("betrachter") });
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    await screen.findByRole("region", { name: "Offene Kennzahlenwerte" });
    expect(screen.queryByRole("button", { name: "Wert erfassen" })).toBeNull();
    expect(screen.queryByRole("button", { name: /bestätigen/ })).toBeNull();
  });

  it("zählt im Quartal drei bestätigte Monatswerte als vollständig", async () => {
    const vorigerMonat = new Date();
    vorigerMonat.setDate(1);
    vorigerMonat.setMonth(vorigerMonat.getMonth() - 1);
    const jahr = vorigerMonat.getFullYear();
    const quartal = Math.floor(vorigerMonat.getMonth() / 3) + 1;
    const MITTELABFLUSS = def("mittelabfluss_monat", "Monatlicher Mittelabfluss", "Monthly cash burn", "betrag", "EUR", { periodizitaet: "monat" });
    const monate = [0, 1, 2].map((i) => zeitraum("monat", jahr, (quartal - 1) * 3 + 1 + i));
    const reihe = (punkte: ReturnType<typeof punkt>[]) => ({ ...reiheDaten, kennzahlen: [{ ...MITTELABFLUSS, angefordert: true, punkte, verdichtung: null }], offen: [] });
    spieleApi({ ...kennzahlenAntworten, [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: reihe(monate.map((m) => punkt(m.beginn, m.ende, "100000", null))) } });
    const { unmount } = rendereApp(`/investments/${BET_ID}?view=metrics`);
    expect(await screen.findByText(/Keine fehlenden Angaben aus dem Kennzahlensatz/)).toBeTruthy();
    unmount();
    spieleApi({ ...kennzahlenAntworten, [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: reihe(monate.slice(0, 2).map((m) => punkt(m.beginn, m.ende, "100000", null))) } });
    rendereApp(`/investments/${BET_ID}?view=metrics`);
    expect(await screen.findByText(/Fehlende Angaben aus dem Kennzahlensatz/)).toBeTruthy();
  });
});

const alsRoleAntwort = () => ({ "/api/v1/me": alsRolle("bearbeiter") });

const abfrageZeile = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  beteiligungId: BET_ID,
  periodeBeginn: "2026-07-01",
  periodeEnde: "2026-09-30",
  faelligAm: "2099-10-15",
  status: "offen",
  sprache: "de",
  hinweis: null,
  tokenAblauf: "2099-11-30T10:00:00.000Z",
  erstelltVon: "x",
  organisation: "Alpha Energie",
  anzahlKennzahlen: 2,
  abgelaufen: false,
  erinnerung: null,
  ...extra,
});

const uebersichtDaten = (abfrage: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
  fondsId: FONDS_ID,
  periode: { beginn: "2026-07-01", ende: "2026-09-30", art: "quartal" },
  kennzahlen: [UMSATZ, EBITDA],
  unternehmen: [
    { beteiligungId: BET_ID, organisation: "Alpha Energie", angefordert: 2, angeforderteSchluessel: ["umsatz", "ebitda"], eingereicht: 1, bestaetigt: 0, fehlend: ["ebitda"], zuPruefen: ["umsatz"], abfrage, ...extra },
    { beteiligungId: "b2", organisation: "Beta Medizin", angefordert: 2, angeforderteSchluessel: ["umsatz", "ebitda"], eingereicht: 2, bestaetigt: 2, fehlend: [], zuPruefen: [], abfrage: null },
  ],
  summe: { angefordert: 4, eingereicht: 3, bestaetigt: 2 },
});

describe("Fonds: Kennzahlenabfragen", () => {
  const seite = `/funds/${FONDS_ID}/metrics`;
  const uebersichtPfad = `/api/v1/fonds/${FONDS_ID}/kennzahlen/uebersicht`;
  const listePfad = `/api/v1/fonds/${FONDS_ID}/kennzahlen/abfragen`;

  it("ein Stichtag aus der Adresse (Link von Quartal) wählt dessen Quartal; eine andere Wahl im Kopf ändert den Zeitraum", async () => {
    // Die Schnellwahl folgt der Uhr: festes Datum.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T10:00:00"));
    const api = spieleApi({ ...kennzahlenAntworten, [uebersichtPfad]: { koerper: uebersichtDaten(null) }, [listePfad]: { koerper: { daten: [] } } });
    const { router } = rendereApp(`${seite}?asOf=2025-06-30`);
    await screen.findByRole("region", { name: "Kennzahlen je Unternehmen im Zeitraum" });
    await waitFor(() => expect(api.anfragen("GET", uebersichtPfad)[0]!.query.get("periode")).toBe("2025-Q2"));
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: "Stichtag: 30.06.2025" }));
    await nutzer.click(await screen.findByRole("button", { name: "Q3 2026" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ stichtag: "2026-09-30" }));
    await waitFor(() => expect(api.anfragen("GET", uebersichtPfad).at(-1)!.query.get("periode")).toBe("2026-Q3"));
  });

  it("zeigt den Stand je Unternehmen für den gewählten Zeitraum und Erinnerungen an offene Anfragen", async () => {
    const api = spieleApi({
      ...kennzahlenAntworten,
      [uebersichtPfad]: { koerper: uebersichtDaten({ id: "a1", status: "offen", faelligAm: "2026-10-15", erinnerung: "ueberfaellig", abgelaufen: false }) },
      [listePfad]: { koerper: { daten: [abfrageZeile("a1", { faelligAm: "2026-10-15", erinnerung: "ueberfaellig" }), abfrageZeile("a2", { organisation: "Beta Medizin", erinnerung: null })] } },
    });
    rendereApp(seite);
    const tabelle = within(await screen.findByRole("region", { name: "Kennzahlen je Unternehmen im Zeitraum" }));
    const alpha = tabelle.getByRole("row", { name: /Alpha Energie/ });
    expect(schmal(alpha.textContent)).toMatch(/2 angefordert, 1 eingereicht, 0 bestätigt/);
    expect(alpha.textContent).toContain("Offen");
    expect(alpha.textContent).toContain("fällig 15.10.2026");
    // Eingereichte, noch nicht bestätigte Werte stehen getrennt von den fehlenden (Rückmeldung aus dem Bewertungstest).
    const kopf = tabelle.getAllByRole("columnheader").map((z) => z.textContent);
    const zellen = within(alpha).getAllByRole("cell").map((z) => z.textContent);
    const spalte = (name: string) => zellen[kopf.indexOf(name) - 1];
    expect(spalte("Fehlt")).toBe("EBITDA");
    expect(spalte("Eingereicht, noch nicht bestätigt")).toBe("Umsatz");
    expect(within(alpha).getByRole("link", { name: "Alpha Energie" }).getAttribute("href")).toBe(`/investments/${BET_ID}?tab=metrics`);
    expect(tabelle.getByRole("row", { name: /Beta Medizin/ }).textContent).toContain("Keine Anfrage");
    expect(screen.getByText("Gesamt: 4 angefordert, 3 eingereicht, 2 bestätigt.")).toBeTruthy();
    // Der Zeitraum geht als Kurzform an die API.
    const q = letztesQuartal();
    expect(api.anfragen("GET", uebersichtPfad)[0]!.query.get("periode")).toBe(`${q.jahr}-Q${q.nummer}`);
    // Erinnerungen
    await userEvent.setup().click(screen.getByRole("tab", { name: /^Erinnerungen/ }));
    const erinnerung = within(await screen.findByRole("region", { name: "Erinnerungen an offene Anfragen" }));
    expect(erinnerung.getByRole("row", { name: /Alpha Energie/ }).textContent).toContain("überfällig seit 15.10.2026");
    expect(erinnerung.queryByRole("row", { name: /Beta Medizin/ })).toBeNull();
  });

  it("legt eine Anfrage an, zeigt den Link einmalig zum Kopieren und das Unternehmen bekommt Sprache, Fälligkeit und Kennzahlen mit", async () => {
    const token = "Z".repeat(43);
    const api = spieleApi({
      ...kennzahlenAntworten,
      ...alsRoleAntwort(),
      [uebersichtPfad]: { koerper: uebersichtDaten(null, { angeforderteSchluessel: ["umsatz"] }) },
      [listePfad]: { koerper: { daten: [] } },
      [`POST /api/v1/beteiligungen/${BET_ID}/kennzahlen/abfragen`]: { status: 201, koerper: { abfrage: { id: "a9" }, link: { token, pfad: `/external/requests/${token}`, ablauf: "2099-11-30T10:00:00.000Z" } } },
    });
    rendereApp(seite);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Abfrage anlegen: Alpha Energie" }));
    fireEvent.change(dialog().getByLabelText("Fällig am"), { target: { value: "2099-10-15" } });
    fireEvent.change(dialog().getByLabelText("Sprache der Seite"), { target: { value: "en" } });
    await nutzer.type(dialog().getByLabelText("Hinweis an das Unternehmen (optional)"), "Bitte bis zum Stichtag.");
    await nutzer.click(dialog().getByRole("button", { name: "Anfrage anlegen" }));
    const link = await screen.findByLabelText("Link zum Kopieren");
    expect((link as HTMLInputElement).value).toBe(`${window.location.origin}/external/requests/${token}`);
    expect(screen.getByText(/Dieser Link wird nur jetzt angezeigt/)).toBeTruthy();
    const body = api.anfragen("POST", `/api/v1/beteiligungen/${BET_ID}/kennzahlen/abfragen`)[0]!.koerper as Record<string, unknown>;
    const q = letztesQuartal();
    expect(body).toMatchObject({ faelligAm: "2099-10-15", sprache: "en", hinweis: "Bitte bis zum Stichtag.", gueltigTage: 30, periodeBeginn: zeitraum("quartal", q.jahr, q.nummer).beginn });
    // Der Satz des Unternehmens: die Jahreskennzahl wird weder angeboten noch mitgeschickt.
    expect(body.schluessel).toEqual(["umsatz"]);
    await nutzer.click(screen.getByRole("button", { name: "Link kopieren" }));
    expect(await screen.findByText("Link kopiert.")).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/external/requests/${token}`);
  });

  it("neuer Link zeigt den neuen Link, Zurückziehen ruft die API; bei Betrachtern fehlen die Knöpfe", async () => {
    const token = "N".repeat(43);
    const api = spieleApi({
      ...kennzahlenAntworten,
      ...alsRoleAntwort(),
      [uebersichtPfad]: { koerper: uebersichtDaten({ id: "a1", status: "offen", faelligAm: "2099-10-15", erinnerung: null, abgelaufen: false }) },
      [listePfad]: { koerper: { daten: [] } },
      "POST /api/v1/kennzahlen/abfragen/a1/neuer-link": { koerper: { abfrage: { id: "a1" }, link: { token, pfad: `/external/requests/${token}`, ablauf: "2099-12-01T10:00:00.000Z" } } },
      "POST /api/v1/kennzahlen/abfragen/a1/widerrufen": { koerper: { id: "a1" } },
    });
    rendereApp(seite);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Neuer Link" }));
    expect(((await screen.findByLabelText("Link zum Kopieren")) as HTMLInputElement).value).toContain(token);
    await nutzer.click(dialog().getByRole("button", { name: "Schließen" }));
    await nutzer.click(await screen.findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Zurückziehen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/abfragen/a1/widerrufen")).toHaveLength(1));
  });

  it("findet beim Mailversand einen späteren Kontakt anhand der E-Mail-Adresse", async () => {
    const personen = Array.from({ length: 25 }, (_, i) => ({
      id: `person-${i}`, vorname: "Kontakt", nachname: `Beispiel ${i}`, email: `kontakt-${i}@beispiel.example`, funktion: "",
    }));
    const pfad = "/api/v1/kennzahlen/abfragen/a1/per-mail";
    const api = spieleApi({
      ...kennzahlenAntworten,
      ...alsRoleAntwort(),
      [uebersichtPfad]: { koerper: uebersichtDaten({ id: "a1", status: "offen", faelligAm: "2099-10-15", abgelaufen: false }, { organisationId: ORG_A }) },
      [listePfad]: { koerper: { daten: [] } },
      [`/api/v1/organisationen/${ORG_A}`]: { koerper: { ...organisationDaten, personen } },
      [`POST ${pfad}`]: { koerper: { abfrage: { id: "a1" }, link: { token: "M".repeat(43), pfad: `/external/requests/${"M".repeat(43)}`, ablauf: "2099-12-01T10:00:00.000Z" } } },
    });
    rendereApp(seite);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Per Mail senden" }));
    const d = within(await screen.findByRole("dialog", { name: "Link per Mail senden" }));
    const empfaenger = await d.findByDisplayValue(/Kontakt Beispiel 0/);
    const senden = d.getByRole("button", { name: "Per Mail senden" }) as HTMLButtonElement;
    await nutzer.clear(empfaenger);
    expect(senden.disabled).toBe(true);
    await nutzer.type(empfaenger, "KONTAKT-24@");
    await nutzer.click(d.getByRole("option", { name: "Kontakt Beispiel 24 kontakt-24@beispiel.example" }));
    await nutzer.click(senden);
    await waitFor(() => expect(api.anfragen("POST", pfad)[0]?.koerper).toEqual({ personId: "person-24" }));
  });

  it("Prüfen: eingereichte Werte mit Anmerkung, einzeln bestätigen oder alle", async () => {
    const detail = {
      abfrage: abfrageZeile("a1", { status: "eingereicht" }),
      organisation: "Alpha Energie",
      kennzahlen: [
        { ...UMSATZ, wert: { id: "w1", wert: "100", status: "eingereicht", quelle: "unternehmen", kommentar: "ohne Sonderposten", verworfenAm: null } },
        { ...EBITDA, wert: { id: "w2", wert: "-5", status: "eingereicht", quelle: "unternehmen", kommentar: null, verworfenAm: null } },
        { ...EBITDA, schluessel: "finanzierungsstand", bezeichnungDe: "Stand der Finanzierung", bezeichnungEn: "Fundraising status", typ: "text", einheit: "", bedingtePflicht: { art: "runway", wert: "6.00", warnungMonate: 12, ausAbfrage: true, stichtag: "2026-09-30" },
          wert: { id: "w3", wert: "Folgerunde in Verhandlung", status: "eingereicht", quelle: "unternehmen", kommentar: null, verworfenAm: null } },
      ],
    };
    const api = spieleApi({
      ...kennzahlenAntworten,
      ...alsRoleAntwort(),
      [uebersichtPfad]: { koerper: uebersichtDaten({ id: "a1", status: "eingereicht", faelligAm: "2099-10-15", erinnerung: null, abgelaufen: false }) },
      [listePfad]: { koerper: { daten: [] } },
      "/api/v1/kennzahlen/abfragen/a1": { koerper: detail },
      "POST /api/v1/kennzahlen/werte/w1/bestaetigen": { koerper: { id: "w1" } },
      "POST /api/v1/kennzahlen/abfragen/a1/bestaetigen": { koerper: { id: "a1", status: "bestaetigt" } },
    });
    rendereApp(seite);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Angaben von Alpha Energie prüfen" }));
    const d = dialog();
    expect(await d.findByText("ohne Sonderposten")).toBeTruthy();
    expect(schmal(d.getByRole("row", { name: /Umsatz/ }).textContent)).toContain("100,00 €");
    expect(schmal(d.getByRole("row", { name: /EBITDA/ }).textContent)).toContain("-5,00 €");
    // Bedingte Pflicht (Issues #583, #699): der Dialog nennt den Grund aus der Pflichtregel.
    expect(d.getByRole("row", { name: /Stand der Finanzierung/ }).textContent).toContain("Pflichtangabe: Der Runway aus den Angaben dieser Abfrage (6,0 Monate) liegt unter der Warnschwelle des Fonds (12 Monate).");
    await nutzer.click(await within(d.getByRole("row", { name: /Umsatz/ })).findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Bestätigen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/werte/w1/bestaetigen")).toHaveLength(1));
    await nutzer.click(d.getByRole("button", { name: "Alle eingereichten Werte bestätigen" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/abfragen/a1/bestaetigen")).toHaveLength(1));
  });

  it("Plan-Dialog: sagt, dass wiederkehrende Abfragen per Mail gehen, und übernimmt die Datenfrist des Fonds als Vorgabe", async () => {
    spieleApi({
      ...kennzahlenAntworten,
      "/api/v1/me": alsRolle("verwalter"),
      [uebersichtPfad]: { koerper: uebersichtDaten(null) },
      [listePfad]: { koerper: { daten: [] } },
      [`/api/v1/investments/${BET_ID}/metrics/request-schedule`]: { koerper: { schedule: null, defaultDueDays: 15 } },
    });
    rendereApp(seite);
    const nutzer = userEvent.setup();
    const zeile = within(await screen.findByRole("row", { name: /Alpha Energie/ }));
    await nutzer.click(await zeile.findByRole("button", { name: "Weitere Aktionen" }));
    await nutzer.click(await screen.findByRole("menuitem", { name: "Abfrage planen" }));
    const d = dialog();
    expect(await d.findByText(/Wiederkehrende Abfragen gehen immer per Mail/)).toBeTruthy();
    expect((d.getByLabelText("Fällig in Tagen nach Periodenende") as HTMLInputElement).value).toBe("15");
  });

  it("Verwalter des Fonds ändert die Auswahl, Bearbeiter sieht sie nur", async () => {
    const api = spieleApi({
      ...kennzahlenAntworten,
      ...{ "/api/v1/me": alsRolle("verwalter") },
      [uebersichtPfad]: { koerper: uebersichtDaten(null) },
      [listePfad]: { koerper: { daten: [] } },
      [`PUT /api/v1/fonds/${FONDS_ID}/kennzahlen/auswahl`]: { koerper: { schluessel: ["umsatz", "ebitda"] } },
    });
    rendereApp(`${seite}?tab=selection`);
    const nutzer = userEvent.setup();
    const gruppe = within(await screen.findByRole("region", { name: "Angeforderte Kennzahlen des Fonds" }));
    expect((gruppe.getByRole("checkbox", { name: /^Umsatz/ }) as HTMLInputElement).checked).toBe(true);
    expect((gruppe.getByRole("checkbox", { name: /^EBITDA/ }) as HTMLInputElement).checked).toBe(false);
    await nutzer.click(gruppe.getByRole("checkbox", { name: /^EBITDA/ }));
    await nutzer.click(gruppe.getByRole("checkbox", { name: /^Verstöße gegen UNGC/ }));
    await nutzer.click(screen.getByRole("button", { name: "Auswahl speichern" }));
    await waitFor(() => expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/kennzahlen/auswahl`)).toHaveLength(1));
    expect(api.anfragen("PUT", `/api/v1/fonds/${FONDS_ID}/kennzahlen/auswahl`)[0]!.koerper).toEqual({ schluessel: ["umsatz", "ebitda"] });
  });

  it("Bearbeiter sieht die Auswahl nur und kann sie nicht speichern", async () => {
    spieleApi({ ...kennzahlenAntworten, "/api/v1/me": alsRolle("bearbeiter"), [uebersichtPfad]: { koerper: uebersichtDaten(null) }, [listePfad]: { koerper: { daten: [] } } });
    rendereApp(`${seite}?tab=selection`);
    await screen.findByRole("region", { name: "Angeforderte Kennzahlen des Fonds" });
    expect(screen.getByText("Die Auswahl ändern Verwalter des Fonds.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Auswahl speichern" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /^Umsatz/ }).matches(":disabled")).toBe(true);
  });
});

describe("Verwaltung: Kennzahlenkatalog", () => {
  it("zeigt den Katalog mit Versionen, legt eine neue Version an und setzt Kennzahlen außer Kraft", async () => {
    const api = spieleApi({
      ...kennzahlenAntworten,
      "/api/v1/fonds": { koerper: { daten: [{ id: FONDS_ID, name: "Beispielfonds I", kurzname: "BF I", vintage: 2019, zeichnungskapital: "60000000.00", waehrung: "EUR" }] } },
      "POST /api/v1/kennzahlen/katalog/umsatz/versionen": { status: 201, koerper: { ...UMSATZ, katalogVersion: 2 } },
      "DELETE /api/v1/kennzahlen/katalog/ebitda": { koerper: { ...EBITDA, gueltigBis: "2026-11-19" } },
      "POST /api/v1/kennzahlen/katalog": { status: 201, koerper: { ...UMSATZ, schluessel: "kunden_wert" } },
    });
    rendereApp("/administration?section=metrics");
    const nutzer = userEvent.setup();
    const tabelle = within(await screen.findByRole("region", { name: "Kennzahlenkatalog" }));
    expect((await tabelle.findByRole("row", { name: /umsatz/ })).textContent).toContain("Umsatz");
    expect(tabelle.getByRole("row", { name: /esg_verstoesse_ungc/ }).textContent).toContain("Ja/Nein");
    expect(api.anfragen("GET", "/api/v1/kennzahlen/katalog")[0]!.query.get("alle")).toBe("false");
    await nutzer.click(screen.getByRole("checkbox", { name: "Alle Versionen zeigen" }));
    await waitFor(() => expect(api.anfragen("GET", "/api/v1/kennzahlen/katalog").some((a) => a.query.get("alle") === "true")).toBe(true));

    await nutzer.click(await screen.findByRole("button", { name: "Neue Version von Umsatz" }));
    fireEvent.change(dialog().getByLabelText("Bezeichnung (Deutsch)"), { target: { value: "Umsatz netto" } });
    fireEvent.change(dialog().getByLabelText("Gültig ab"), { target: { value: "2027-01-01" } });
    await nutzer.click(dialog().getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/katalog/umsatz/versionen")).toHaveLength(1));
    expect(api.anfragen("POST", "/api/v1/kennzahlen/katalog/umsatz/versionen")[0]!.koerper).toMatchObject({ bezeichnungDe: "Umsatz netto", gueltigAb: "2027-01-01", einheit: "EUR", pflicht: true });

    await nutzer.click(screen.getByRole("button", { name: "EBITDA außer Kraft setzen" }));
    await waitFor(() => expect(api.anfragen("DELETE", "/api/v1/kennzahlen/katalog/ebitda")).toHaveLength(1));

    await nutzer.click(screen.getByRole("button", { name: "Neue Kennzahl" }));
    await nutzer.type(dialog().getByLabelText("Schlüssel"), "kunden_wert");
    await nutzer.type(dialog().getByLabelText("Bezeichnung (Deutsch)"), "Kundenwert");
    await nutzer.type(dialog().getByLabelText("Bezeichnung (Englisch)"), "Customer value");
    // Bedingte Pflicht (Issue #699): nur Zahlenkennzahlen stehen als Bezug zur Wahl, dazu der Runway.
    const bedingung = dialog().getByLabelText("Pflicht nur, wenn") as HTMLSelectElement;
    expect([...bedingung.options].map((o) => o.textContent)).toContain("EBITDA die kritische Schwelle erreicht");
    expect([...bedingung.options].some((o) => o.textContent?.includes("UNGC"))).toBe(false);
    await nutzer.selectOptions(bedingung, "ebitda");
    await nutzer.click(dialog().getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(api.anfragen("POST", "/api/v1/kennzahlen/katalog")).toHaveLength(1));
    expect(api.anfragen("POST", "/api/v1/kennzahlen/katalog")[0]!.koerper).toMatchObject({ schluessel: "kunden_wert", bezeichnungDe: "Kundenwert", bezeichnungEn: "Customer value", typ: "betrag", kategorie: "finanzen", pflichtBedingung: { art: "metric", schluessel: "ebitda" } });
  });

  it("Fehler der API erscheinen übersetzt im Dialog", async () => {
    spieleApi({
      ...kennzahlenAntworten,
      "POST /api/v1/kennzahlen/katalog": { status: 409, koerper: { error: { code: "metric_exists", message: "x" } } },
    });
    rendereApp("/administration?section=metrics");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Neue Kennzahl" }));
    await nutzer.type(dialog().getByLabelText("Schlüssel"), "umsatz");
    await nutzer.type(dialog().getByLabelText("Bezeichnung (Deutsch)"), "Umsatz");
    await nutzer.type(dialog().getByLabelText("Bezeichnung (Englisch)"), "Revenue");
    await nutzer.click(dialog().getByRole("button", { name: "Speichern" }));
    expect(await dialog().findByText(/Diese Kennzahl gibt es schon/)).toBeTruthy();
  });
});
