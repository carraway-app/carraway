import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { portfolioAnApi } from "@carraway/api/portfolio-vertrag";
import { BET_ID, bewertungZeile, FONDS_ID, ORG_A, rendereApp, spieleApi } from "../test/hilfen";

/** Gespeicherter Bewertungsbogen in der Bewertungsliste (Issue #544). Alle Daten sind erfunden. */

const URL = `/investments/${BET_ID}?tab=valuation`;
const LISTE = `/api/v1/beteiligungen/${BET_ID}/bewertungen`;
const KATALOG = "/api/v1/kennzahlen/katalog";
const RICHTLINIEN_API = "/api/v1/valuation-policies";
const REFERENZ_API = `/api/v1/investments/${BET_ID}/valuation-references`;
const BOGEN_API = `/api/v1/investments/${BET_ID}/valuation-sheets`;

const kriterium = (key: string, question: string, metrics: string[]) => ({
  key, question, help: "", observation: "Keine wesentliche Veränderung", levels: [{ discountPercent: 25, label: "Wesentlicher Rückgang" }], metrics,
});
/** Zwei Versionen mit denselben Schlüsseln: Der Bogen gehört zur älteren. */
const RICHTLINIEN = [
  { version: 2, name: "Beispielbewertung neu", roundChecks: [], criteria: [kriterium("liquidity", "Neuere Frage zur Liquidität", ["cash_position"])] },
  {
    version: 1, name: "Beispielbewertung", roundChecks: [],
    criteria: [kriterium("liquidity", "Wie hat sich die Liquiditätslage verändert?", ["cash_position"]), kriterium("revenue_trend", "Wie hat sich der Umsatz entwickelt?", ["revenue"])],
  },
];

/** Katalog in den internen Schlüsseln; die API gibt sie als `cash_position` und `revenue` aus. */
const definition = (schluessel: string, bezeichnungDe: string, bezeichnungEn: string) => ({ schluessel, bezeichnungDe, bezeichnungEn, typ: "betrag", einheit: "EUR", gueltigAb: "2020-01-01", katalogVersion: 1 });
const katalog = { daten: [definition("liquiditaet", "Kontostand", "Cash balance"), definition("umsatz", "Umsatzerlöse", "Sales revenue")] };

const bogen = {
  policyVersion: 1,
  referenceId: "00000000-0000-4000-8000-000000000001",
  referenceValue: "100000.00",
  discountPercent: 25,
  proposedValue: "75000.00",
  answers: [
    { key: "liquidity", answer: "Der Kontostand ist deutlich gesunken.\nDie Planung wird überarbeitet.", level: 25, evidence: "Saldenliste zum Stichtag, Konto 1200", notes: "Rückfrage zur Planung offen" },
    { key: "revenue_trend", answer: "", level: null, evidence: "", notes: "" },
  ],
  metrics: [
    { key: "cash_position", id: "00000000-0000-4000-8000-000000000002", value: "123400.00", periodStart: "2026-09-01", periodEnd: "2026-09-30",
      previous: { id: "00000000-0000-4000-8000-000000000003", value: "120000.00", periodStart: "2026-06-01", periodEnd: "2026-06-30" } },
    { key: "revenue", id: null, value: null, periodStart: null, periodEnd: null },
  ],
  missing: ["revenue", "criterion:revenue_trend"],
};

const BEGRUENDUNG = "Der Abschlag folgt der Liquidität.\n\nDie Umsatzangaben werden nachgereicht.\n\nBis dahin bleibt das Kriterium offen.";
const BEOBACHTUNG = { ...kriterium("markt", "Was hat sich im Markt verändert?", []), levels: [], observation: "Entwicklung dokumentiert" };
const antworten = (blatt: typeof bogen = bogen) => ({
  [LISTE]: { koerper: { daten: [bewertungZeile("s1", "2026-09-30", "75000.00", "entwurf", { methode: "sonstige", begruendung: BEGRUENDUNG, bogen: blatt })] } },
  [RICHTLINIEN_API]: { koerper: RICHTLINIEN },
  [KATALOG]: { koerper: katalog },
});

const schmal = (text: string | null) => (text ?? "").replace(/\s+/g, " ");

describe("Beobachtungskriterien", () => {
  it("legt eine Richtlinienversion mit leerer Stufenliste an", async () => {
    const api = spieleApi({ [RICHTLINIEN_API]: { koerper: [] }, [`POST ${RICHTLINIEN_API}`]: { status: 201, koerper: {} } });
    rendereApp("/administration?tab=kennzahlen");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Version anlegen" }));
    const dialog = within(screen.getByRole("dialog", { name: "Bewertungsrichtlinie anlegen" }));
    await nutzer.type(dialog.getByLabelText("Name", { exact: true }), "Marktbeobachtung");
    await nutzer.click(dialog.getByRole("button", { name: "Kriterium hinzufügen" }));
    await nutzer.type(dialog.getByLabelText("Schlüssel", { exact: true }), BEOBACHTUNG.key);
    await nutzer.type(dialog.getByLabelText("Frage", { exact: true }), BEOBACHTUNG.question);
    await nutzer.type(dialog.getByLabelText("Beobachtungsfall ohne Abschlag"), BEOBACHTUNG.observation);
    await nutzer.click(dialog.getByRole("button", { name: "Version speichern" }));
    await waitFor(() => expect(api.anfragen("POST", RICHTLINIEN_API)[0]?.koerper).toMatchObject({ criteria: [BEOBACHTUNG] }));
  });

  it("speichert die Beobachtung als 0 Prozent und zeigt sie im gespeicherten Bogen", async () => {
    const regel = { version: 1, name: "Marktbeobachtung", roundChecks: [], criteria: [BEOBACHTUNG] };
    const antwort = { key: BEOBACHTUNG.key, answer: "Entwicklung erfasst.", level: 0, evidence: "", notes: "" };
    const api = spieleApi({
      ...antworten({ ...bogen, answers: [antwort], discountPercent: 0, metrics: [], missing: [] }),
      [RICHTLINIEN_API]: { koerper: [regel] },
      [REFERENZ_API]: { koerper: [{ id: bogen.referenceId, asOfDate: "2026-09-30", value: "100000.00" }] },
      [`POST ${BOGEN_API}`]: { status: 201, koerper: {} },
    });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Bewertung erfassen" }));
    await nutzer.click(screen.getByRole("button", { name: "Mit Richtlinie" }));
    const editor = within(await screen.findByRole("dialog", { name: /^Bewertungsbogen · / }));
    fireEvent.change(await editor.findByLabelText("Stichtag"), { target: { value: "2026-09-30" } });
    const auswahl = editor.getByRole("combobox", { name: "Beobachtung" });
    expect(editor.getAllByRole("option").map((o) => o.textContent)).toEqual(["Offen", "0 % · Entwicklung dokumentiert"]);
    await nutzer.selectOptions(auswahl, "0");
    await nutzer.type(editor.getByLabelText("Antwort"), antwort.answer);
    await nutzer.click(editor.getByRole("button", { name: "Entwurf speichern" }));
    await waitFor(() => expect(api.anfragen("POST", BOGEN_API)[0]?.koerper).toMatchObject({
      answers: [{ key: antwort.key, answer: antwort.answer, level: 0 }],
    }));

    await nutzer.click(await screen.findByRole("button", { name: /^Bewertungsbogen v1/ }));
    const panel = await screen.findByRole("dialog", { name: /^Bewertungsbogen v1 · / });
    expect(await within(panel).findByRole("heading", { name: BEOBACHTUNG.question })).toBeTruthy();
    expect(panel.getAttribute("aria-labelledby")).toBeTruthy();
    expect(schmal(panel.textContent)).toContain("Beobachtung0 % · Entwicklung dokumentiert");
  });
});

describe("Bogen in der Akte", () => {
  it("steht im Abschnitt Wert, sobald die Bewertung offen ist, und behält Eingaben beim Wechsel des Abschnitts", async () => {
    const regel = { version: 1, name: "Marktbeobachtung", roundChecks: [], criteria: [BEOBACHTUNG] };
    const zeile = { beteiligungId: BET_ID, organisation: "Alpha Energie", organisationId: ORG_A, aktiv: true, memoOffen: false, entwurf: null, freigegeben: null, abfrage: null };
    spieleApi({
      [RICHTLINIEN_API]: { koerper: [regel] },
      [REFERENZ_API]: { koerper: [{ id: bogen.referenceId, asOfDate: "2026-09-30", value: "100000.00" }] },
      [`/api/v1/funds/${FONDS_ID}/valuation-workspace`]: { koerper: portfolioAnApi({ waehrung: "EUR", zeilen: [zeile] }) },
    });
    rendereApp(`/investments/${BET_ID}?asOf=2026-09-30`);
    const nutzer = userEvent.setup();
    const leiste = () => within(screen.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ }));
    // Das Band führt zum Bogen im Abschnitt Wert; die Leiste zeigt den offenen Schritt am Abschnitt.
    const band = within(await screen.findByRole("region", { name: "Quartal Q3 2026" }));
    await waitFor(() => expect(leiste().getByRole("link", { name: "Wert, Nächster Schritt: Bewerten" })).toBeTruthy());
    await nutzer.click(band.getByRole("button", { name: "Bewerten" }));
    const karte = within(await screen.findByRole("region", { name: /^Bewertungsbogen · / }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await nutzer.type(await karte.findByLabelText("Antwort"), "Entwicklung erfasst.");
    await nutzer.click(leiste().getByRole("link", { name: /^Kennzahlen/ }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /^Bewertungsbogen · / })).toBeNull());
    await nutzer.click(leiste().getByRole("link", { name: /^Wert/ }));
    const wieder = within(await screen.findByRole("region", { name: /^Bewertungsbogen · / }));
    expect((await wieder.findByLabelText("Antwort") as HTMLTextAreaElement).value).toBe("Entwicklung erfasst.");
    expect(wieder.getByRole("button", { name: "Entwurf speichern" })).toBeTruthy();
  });

  it("zeigt je Kriterium den Verlauf mit Vorquartal; der Schalter blendet ihn aus und die Wahl bleibt gemerkt", async () => {
    const regel = { version: 1, name: "Beispielbewertung", roundChecks: [], criteria: [kriterium("liquidity", "Wie hat sich die Liquiditätslage verändert?", ["cash_position"])] };
    const zeile = { beteiligungId: BET_ID, organisation: "Alpha Energie", organisationId: ORG_A, aktiv: true, memoOffen: false, entwurf: null, freigegeben: null, abfrage: null };
    const wertAm = (ende: string, w: string) => ({
      periodeBeginn: `${ende.slice(0, 8)}01`, periodeEnde: ende, plan: null, forecast: null, abweichung: null,
      ist: { id: `i-${ende}`, wert: w, quelle: "intern", bestaetigtAm: "2026-10-05T10:00:00.000Z", kommentar: null },
    });
    const liquiditaet = {
      id: "d-liquiditaet", schluessel: "liquiditaet", katalogVersion: 1, bezeichnungDe: "Kontostand", bezeichnungEn: "Cash balance", einheit: "EUR", typ: "betrag",
      kategorie: "finanzen", periodizitaet: "quartal", aggregation: "stand", pflicht: false, reihenfolge: 10, gueltigAb: "2020-01-01", gueltigBis: null,
      angefordert: false, verdichtung: null,
      punkte: [wertAm("2026-03-31", "150000"), wertAm("2026-06-30", "120000"), wertAm("2026-09-30", "123400")],
    };
    const antwortenMitReihe = {
      [RICHTLINIEN_API]: { koerper: [regel] },
      [KATALOG]: { koerper: katalog },
      [REFERENZ_API]: { koerper: [{ id: bogen.referenceId, asOfDate: "2026-09-30", value: "100000.00" }] },
      [`/api/v1/funds/${FONDS_ID}/valuation-workspace`]: { koerper: portfolioAnApi({ waehrung: "EUR", zeilen: [zeile] }) },
      [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: { beteiligungId: BET_ID, fondsId: FONDS_ID, von: null, bis: "2026-09-30", stand: null, kennzahlen: [liquiditaet], offen: [], runway: null } },
    };
    spieleApi(antwortenMitReihe);
    rendereApp(`/investments/${BET_ID}?asOf=2026-09-30`);
    const nutzer = userEvent.setup();
    await nutzer.click(within(await screen.findByRole("region", { name: "Quartal Q3 2026" })).getByRole("button", { name: "Bewerten" }));
    const karte = within(await screen.findByRole("region", { name: /^Bewertungsbogen · / }));
    const linie = await karte.findByRole("img", { name: /^Verlauf Kontostand: 3 Werte/ });
    expect(schmal(linie.getAttribute("aria-label"))).toBe("Verlauf Kontostand: 3 Werte von 150.000,00 € bis 123.400,00 €. Vorquartal 120.000,00 €.");
    expect(linie.querySelector(".app-bogen-spark__vorquartal")).toBeTruthy();
    expect(linie.querySelector(".app-bogen-spark__stichtag")).toBeTruthy();
    const axeErgebnis = await axe.run(screen.getByRole("region", { name: /^Bewertungsbogen · / }), { runOnly: { type: "rule", values: ["label-content-name-mismatch", "aria-allowed-attr", "aria-valid-attr-value", "aria-allowed-role", "button-name", "label", "svg-img-alt"] }, resultTypes: ["violations"] });
    expect(axeErgebnis.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
    const schalter = karte.getByRole("switch", { name: "Verlauf je Kriterium" });
    expect((schalter as HTMLInputElement).checked).toBe(true);
    schalter.focus();
    await nutzer.keyboard(" ");
    await waitFor(() => expect(karte.queryByRole("img", { name: /^Verlauf Kontostand/ })).toBeNull());
    // Die Werte bleiben als Text stehen.
    expect(schmal(karte.getByText(/^Vorquartal:/).textContent)).toContain("120.000,00 €");
    // Neu geöffnet bleibt der Verlauf aus.
    cleanup();
    spieleApi(antwortenMitReihe);
    rendereApp(`/investments/${BET_ID}?asOf=2026-09-30`);
    await userEvent.setup().click(within(await screen.findByRole("region", { name: "Quartal Q3 2026" })).getByRole("button", { name: "Bewerten" }));
    const neu = within(await screen.findByRole("region", { name: /^Bewertungsbogen · / }));
    expect(((await neu.findByRole("switch", { name: "Verlauf je Kriterium" })) as HTMLInputElement).checked).toBe(false);
    expect(neu.queryByRole("img", { name: /^Verlauf Kontostand/ })).toBeNull();
  });
});

it("übernimmt keinen alten Beleg und erhält die Eingaben beim Nachtragen von Kennzahlen", async () => {
  const alt = bewertungZeile("s1", "2026-06-30", "75000.00", "freigegeben", { bogen });
  spieleApi({
    ...antworten(),
    [LISTE]: { koerper: { daten: [alt] } },
    [REFERENZ_API]: { koerper: [{ id: bogen.referenceId, asOfDate: "2026-06-30", value: "100000.00" }] },
    [`/api/v1/beteiligungen/${BET_ID}/kennzahlen`]: { koerper: { kennzahlen: [], runway: null } },
  });
  const nutzer = userEvent.setup();
  rendereApp(URL);
  await nutzer.click(await screen.findByRole("button", { name: "Bewertung erfassen" }));
  await nutzer.click(screen.getByRole("button", { name: "Mit Richtlinie" }));
  const editor = () => within(screen.getByRole("dialog", { name: /^Bewertungsbogen · / }));
  await screen.findByRole("dialog", { name: /^Bewertungsbogen · / });
  fireEvent.change(await editor().findByLabelText("Stichtag"), { target: { value: "2026-09-30" } });
  expect((editor().getByLabelText("Beleg oder Fundstelle") as HTMLInputElement).value).toBe("");
  fireEvent.change(editor().getByLabelText("Notizen"), { target: { value: "Noch zu prüfen" } });
  const nachtragen = (await editor().findAllByRole("button", { name: "Kennzahlen nachtragen" }))[0]!;
  await nutzer.click(nachtragen);
  const kennzahlen = within(await screen.findByRole("dialog", { name: "Kennzahlenwert erfassen" }));
  await nutzer.click(kennzahlen.getByRole("button", { name: "Schließen" }));
  expect((editor().getByLabelText("Notizen") as HTMLTextAreaElement).value).toBe("Noch zu prüfen");
});

describe("Gespeicherter Bewertungsbogen", () => {
  afterEach(() => localStorage.removeItem("carraway.sprache"));

  it("öffnet sich per Tastatur außerhalb der gekürzten Zellen und zeigt Fragen und Bezeichnungen seiner Richtlinienversion", async () => {
    spieleApi(antworten());
    rendereApp(URL);
    const nutzer = userEvent.setup();
    const oeffner = await screen.findByRole("button", { name: "Bewertungsbogen v1: Bewertung zum 30.09.2026" });
    // Freitextzellen zeigen nur zwei Zeilen; dort darf weder der Öffner noch der Bogen liegen.
    expect(oeffner.closest(".cw-tabelle__vorschau")).toBeNull();
    oeffner.focus();
    await nutzer.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: /^Bewertungsbogen v1 · / });
    const inhalt = within(dialog).getByRole("region", { name: "Inhalt des Bewertungsbogens" });
    expect(await within(inhalt).findByText(/Vorquartal:.*120/)).toBeTruthy();
    expect(document.activeElement).toBe(inhalt);
    expect(await within(dialog).findByRole("heading", { name: "Wie hat sich die Liquiditätslage verändert?" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Wie hat sich der Umsatz entwickelt?" })).toBeTruthy();
    expect(inhalt.querySelector(".cw-tabelle__vorschau")).toBeNull();

    const text = schmal(dialog.textContent);
    for (const erwartet of [
      "Beispielbewertung v1", "25 % · Wesentlicher Rückgang", "Der Kontostand ist deutlich gesunken. Die Planung wird überarbeitet.",
      "Saldenliste zum Stichtag, Konto 1200", "Rückfrage zur Planung offen", "Bis dahin bleibt das Kriterium offen.",
      "Kennzahl fehlt: Umsatzerlöse", "Kriterium offen: Wie hat sich der Umsatz entwickelt?", "KontostandStichtag: 123.400,00 € · 09/2026", "UmsatzerlöseStichtag: Fehlt", "75.000,00 €",
    ]) expect(text).toContain(erwartet);
    for (const intern of ["Neuere Frage", "liquidity", "revenue_trend", "cash_position", "liquiditaet", "criterion:"]) expect(text).not.toContain(intern);

    await nutzer.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(oeffner);
  });

  it("nennt Beschriftungen und Kennzahlen auf Englisch", async () => {
    spieleApi(antworten());
    localStorage.setItem("carraway.sprache", "en");
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Valuation sheet v1: valuation at 30/09/2026" }));
    const dialog = await screen.findByRole("dialog", { name: /^Valuation sheet v1 · / });
    expect(await within(dialog).findByRole("heading", { name: "Missing information" })).toBeTruthy();
    const text = schmal(dialog.textContent);
    for (const erwartet of [
      "Valuation policy", "Discount level25% · Wesentlicher Rückgang", "Discount levelPending", "AnswerMissing", "Evidence or source reference",
      "Metric missing: Sales revenue", "Criterion pending: Wie hat sich der Umsatz entwickelt?", "Cash balanceValuation date: €123,400.00 · 09/2026", "Proposed value€75,000.00",
    ]) expect(text).toContain(erwartet);
    for (const intern of ["liquidity", "revenue_trend", "cash_position", "criterion:", "Kontostand123", "Fehlende Angaben"]) expect(text).not.toContain(intern);
  });

  it("weist ohne Leserecht für Kennzahlen auf die ausgeblendeten Angaben hin", async () => {
    const api = spieleApi(antworten({ ...bogen, answers: [{ ...bogen.answers[0]!, level: 0 }], metrics: [], missing: [] }));
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^Bewertungsbogen v1/ }));
    const dialog = await screen.findByRole("dialog", { name: /^Bewertungsbogen v1 · / });
    expect(await within(dialog).findByText("Kennzahlenwerte und fehlende Kennzahlen werden nur mit Leserecht für Kennzahlen angezeigt.")).toBeTruthy();
    expect(schmal(dialog.textContent)).toContain("0 % · Keine wesentliche Veränderung");
    expect(within(dialog).queryByText("Es fehlen keine Angaben.")).toBeNull();
    expect(api.anfragen("GET", KATALOG)).toHaveLength(0);
  });
});

describe("Runde ohne Bewertung und Ausgangswert aus der Runde (Issue #650)", () => {
  const RUNDEN_API = `/api/v1/organizations/${ORG_A}/financing-rounds`;
  const runde = { id: "00000000-0000-4000-8000-0000000000a1", organisationId: ORG_A, art: "eigenkapital", status: "abgeschlossen", bezeichnung: "Serie B", datum: "2026-08-14", preisJeAnteil: "12.5000", positionen: [] };

  it("weist auf die Runde ohne Bewertung hin und belegt den Ausgangswert mit dieser Runde vor", async () => {
    spieleApi({
      [LISTE]: { koerper: { daten: [bewertungZeile("s0", "2026-06-30", "70000.00", "freigegeben", { methode: "letzte_runde", begruendung: "Runde" })] } },
      [RICHTLINIEN_API]: { koerper: [{ ...RICHTLINIEN[1]!, roundChecks: ["Sind Ausgabepreis und Konditionen belegt?"] }] },
      [KATALOG]: { koerper: katalog },
      [REFERENZ_API]: { koerper: [] },
      [RUNDEN_API]: { koerper: { daten: [runde] } },
    });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    expect(await screen.findByText(/Zur Runde Serie B vom 14\.08\.2026 gibt es noch keine Bewertung\./)).toBeTruthy();
    await nutzer.click(screen.getByRole("button", { name: "Bewertung zum 14.08.2026 erfassen" }));
    const editor = within(await screen.findByRole("dialog", { name: /^Bewertungsbogen · / }));
    expect(((await editor.findByLabelText("Stichtag")) as HTMLInputElement).value).toBe("2026-08-14");
    expect(editor.getByText(/fehlt der Ausgangswert/)).toBeTruthy();
    await nutzer.click(editor.getByRole("button", { name: "Ausgangswert festlegen" }));
    const panel = within(await screen.findByRole("dialog", { name: "Ausgangswert festlegen" }));
    expect((panel.getByLabelText("Herkunft") as HTMLSelectElement).value).toBe("financingRound");
    await waitFor(() => expect((panel.getByLabelText("Finanzierungsrunde") as HTMLSelectElement).value).toBe(runde.id));
  });
});
