import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { portfolioAnApi } from "@carraway/api/portfolio-vertrag";
import { BET_ID, bewertungZeile, FONDS_ID, ORG_A, rendereApp, spieleApi } from "../test/hilfen";
import { vorschlagAus } from "../komponenten/Bewertungsrichtlinie";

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
  await nutzer.click(kennzahlen.getByRole("button", { name: "Abbrechen" }));
  expect((editor().getByLabelText("Notizen") as HTMLTextAreaElement).value).toBe("Noch zu prüfen");
  // Auch nach dem Unterdialog gehen die Eingaben nicht ohne Rückfrage verloren.
  await nutzer.click(editor().getByRole("button", { name: "Abbrechen" }));
  expect(screen.getByRole("alertdialog", { name: "Eingaben verwerfen?" })).toBeTruthy();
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
      "Kennzahl fehlt: Umsatzerlöse", "Stufe und Antwort fehlen: Wie hat sich der Umsatz entwickelt?", "KontostandStichtag: 123.400,00 € · 09/2026", "UmsatzerlöseStichtag: Fehlt", "75.000,00 €",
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
      "Metric missing: Sales revenue", "Level and answer missing: Wie hat sich der Umsatz entwickelt?", "Cash balanceValuation date: €123,400.00 · 09/2026", "Proposed value€75,000.00",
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

describe("Rückmeldungen aus dem Bewertungstest", () => {
  it("rechnet den Vorschlag im Bogen in Cent und rundet wie die API", () => {
    expect(vorschlagAus("1092118.10", 25)).toBe("819088.58");
    expect(vorschlagAus("90000.00", 25)).toBe("67500.00");
    expect(vorschlagAus("0.05", 10)).toBe("0.05");
  });

  const RUNDEN_API = `/api/v1/organizations/${ORG_A}/financing-rounds`;
  const VORSCHAU_API = `/api/v1/investments/${BET_ID}/valuation-reference-preview`;
  const regel = { version: 1, name: "Beispielbewertung", roundChecks: ["Sind Ausgabepreis und Konditionen belegt?"], criteria: [kriterium("markt", "Wie hat sich der Markt entwickelt?", [])], allowLowerPriceReference: false };
  const referenzen = [
    { id: "00000000-0000-4000-8000-0000000000c2", asOfDate: "2026-10-15", value: "90000.00", source: "manual", justification: "Neuer Ansatz", round: null },
    { id: "00000000-0000-4000-8000-0000000000c1", asOfDate: "2026-06-30", value: "100000.00", source: "entry", justification: "Einstieg", round: null },
  ];

  it("öffnet mit dem Stichtag der laufenden Runde und behält Stufen und Antworten beim Wechsel des Stichtags", async () => {
    const api = spieleApi({ ...antworten(), [LISTE]: { koerper: { daten: [] } }, [RICHTLINIEN_API]: { koerper: [regel] }, [REFERENZ_API]: { koerper: referenzen }, [`POST ${BOGEN_API}`]: { status: 201, koerper: {} } });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Bewertung erfassen" }));
    await nutzer.click(screen.getByRole("button", { name: "Mit Richtlinie" }));
    const editor = within(await screen.findByRole("dialog", { name: /^Bewertungsbogen · / }));
    // Die Testdaten haben eine laufende Runde zum 31.12.2026.
    expect(((await editor.findByLabelText("Stichtag")) as HTMLInputElement).value).toBe("2026-12-31");
    await nutzer.selectOptions(editor.getByRole("combobox", { name: "Abschlagsstufe" }), "25");
    await nutzer.type(editor.getByLabelText("Antwort"), "Rückgang dokumentiert.");
    fireEvent.change(editor.getByLabelText("Stichtag"), { target: { value: "2026-09-30" } });
    expect((editor.getByRole("combobox", { name: "Abschlagsstufe" }) as HTMLSelectElement).value).toBe("25");
    expect((editor.getByLabelText("Antwort") as HTMLTextAreaElement).value).toBe("Rückgang dokumentiert.");
    // Zum 30.09. gilt ein anderer Ausgangswert; der Bogen sagt das, statt Eingaben zu verwerfen.
    expect(schmal(editor.getByText(/Eingaben bleiben erhalten/).textContent)).toContain("100.000,00 €");
    await nutzer.type(editor.getByLabelText("Begründung"), "Begründet.");
    await nutzer.click(editor.getByRole("button", { name: "Entwurf speichern" }));
    await waitFor(() => expect(api.anfragen("POST", BOGEN_API)[0]?.koerper).toMatchObject({ asOfDate: "2026-09-30", referenceId: referenzen[1]!.id, answers: [{ key: "markt", level: 25 }] }));
  });

  it("zeigt, ob Stufe oder Antwort fehlt, und verlangt für einen abweichenden Wert eine eigene Begründung", async () => {
    const api = spieleApi({ ...antworten(), [LISTE]: { koerper: { daten: [] } }, [RICHTLINIEN_API]: { koerper: [regel] }, [REFERENZ_API]: { koerper: referenzen }, [`POST ${BOGEN_API}`]: { status: 201, koerper: {} } });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Bewertung erfassen" }));
    await nutzer.click(screen.getByRole("button", { name: "Mit Richtlinie" }));
    const editor = within(await screen.findByRole("dialog", { name: /^Bewertungsbogen · / }));
    const kriteriumA = within(await editor.findByRole("region", { name: "Wie hat sich der Markt entwickelt?" }));
    expect(kriteriumA.getByText("Stufe und Antwort fehlen")).toBeTruthy();
    // Der Fuß zählt die offenen Angaben und springt zur ersten.
    await nutzer.click(editor.getByRole("button", { name: /^Noch \d+ Angaben offen$/ }));
    expect(document.activeElement).toBe(editor.getAllByLabelText("Antwort")[0]);
    expect(schmal(editor.getByLabelText("Antwort").getAttribute("aria-describedby") ? document.getElementById(editor.getByLabelText("Antwort").getAttribute("aria-describedby")!.split(" ")[0]!)?.textContent ?? "" : "")).toContain("Pflichtangabe");
    await nutzer.selectOptions(editor.getByRole("combobox", { name: "Abschlagsstufe" }), "25");
    expect(kriteriumA.getByText("Antwort fehlt")).toBeTruthy();
    await nutzer.type(editor.getByLabelText("Antwort"), "Rückgang dokumentiert.");
    expect(kriteriumA.queryByText(/fehlt/)).toBeNull();
    // Vorschlag 90.000 € − 25 % = 67.500 €; ein anderer Wert braucht die Begründung der Abweichung.
    const vorschlag = () => schmal(editor.getByRole("complementary", { name: "Vorschlag" }).textContent);
    expect(vorschlag()).toContain("90.000,00 € abzüglich 25 % = 67.500,00 €");
    expect(editor.queryByLabelText("Begründung der Abweichung")).toBeNull();
    await nutzer.type(editor.getByLabelText("Abweichender Wert (optional)"), "60000");
    const abweichung = editor.getByLabelText("Begründung der Abweichung") as HTMLTextAreaElement;
    expect(abweichung.required).toBe(true);
    expect(vorschlag()).toContain("−7.500,00 €");
    await nutzer.type(abweichung, "Vergleichstransaktion liegt niedriger.");
    await nutzer.click(editor.getByRole("button", { name: "Entwurf speichern" }));
    await waitFor(() => expect(api.anfragen("POST", BOGEN_API)[0]?.koerper).toMatchObject({ wert: "60000", overrideJustification: "Vergleichstransaktion liegt niedriger." }));
  });

  it("kennzeichnet eine Abweichung in der Liste und im gespeicherten Bogen und nennt fehlende Stufe und Antwort getrennt", async () => {
    const blatt = { ...bogen, overrideJustification: "Vergleichstransaktion liegt niedriger.", answers: [{ ...bogen.answers[0]!, answer: "" }, bogen.answers[1]!], missing: ["revenue", "criterion:liquidity", "criterion:revenue_trend"] };
    spieleApi({ ...antworten(blatt), [LISTE]: { koerper: { daten: [bewertungZeile("s1", "2026-09-30", "70000.00", "entwurf", { methode: "sonstige", begruendung: BEGRUENDUNG, bogen: blatt })] } } });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    const tabelle = await screen.findByRole("table", { name: "Bewertungen mit Status und Verlauf" });
    expect(schmal(tabelle.textContent)).toContain("Weicht vom Vorschlag ab: −5.000,00 €");
    await nutzer.click(screen.getByRole("button", { name: /^Bewertungsbogen v1/ }));
    const dialog = await screen.findByRole("dialog", { name: /^Bewertungsbogen v1 · / });
    await within(dialog).findByRole("heading", { name: "Begründung der Abweichung" });
    const text = schmal(dialog.textContent);
    for (const erwartet of ["Abweichung vom Vorschlag−5.000,00 €", "Vergleichstransaktion liegt niedriger.", "Antwort fehlt: Wie hat sich die Liquiditätslage verändert?", "Stufe und Antwort fehlen: Wie hat sich der Umsatz entwickelt?"]) expect(text).toContain(erwartet);
  });

  it("beschriftet im Dialog Ausgangswert festlegen, welche Runde und welcher Stand gerechnet wird", async () => {
    const runde1 = { id: "00000000-0000-4000-8000-0000000000a1", organisationId: ORG_A, art: "eigenkapital", status: "abgeschlossen", bezeichnung: "Runde 1", datum: "2026-03-31", preisJeAnteil: "12.0000", positionen: [] };
    const runde2 = { ...runde1, id: "00000000-0000-4000-8000-0000000000a2", bezeichnung: "Runde 2", datum: "2026-08-31", preisJeAnteil: "8.0000" };
    const geltend = { id: "00000000-0000-4000-8000-0000000000c3", asOfDate: "2026-08-31", value: "1200.00", source: "financingRound", justification: "Runde 2", round: { roundId: runde2.id, policyVersion: 1, qualified: true, lowerPrice: true, checks: [] } };
    const vorschau = {
      round: { name: "Runde 1", date: "2026-03-31" }, previousRound: null, sharesAsOf: "2026-09-30",
      reference: { asOfDate: "2026-08-31", source: "financingRound", value: "1200.00", round: { name: "Runde 2", date: "2026-08-31" } },
      previousSharePrice: null, referenceSharePrice: "8.0000", comparisonSource: "reference", referenceValue: "1200.00",
      lowerPrice: null, lowerThanReference: false, eligibleWithoutQualification: false,
      calculation: { shares: "150", sharePrice: "12.0000", proposedValue: "1800.00", currency: "EUR", localCurrency: "EUR", rate: "1" },
    };
    const api = spieleApi({ ...antworten(), [RICHTLINIEN_API]: { koerper: [regel] }, [REFERENZ_API]: { koerper: [geltend] }, [RUNDEN_API]: { koerper: { daten: [runde1, runde2] } }, [VORSCHAU_API]: { koerper: vorschau }, [`POST ${REFERENZ_API}`]: { status: 201, koerper: { id: "x" } } });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Ausgangswert festlegen" }));
    const panel = within(await screen.findByRole("dialog", { name: "Ausgangswert festlegen" }));
    fireEvent.change(panel.getByLabelText("Stichtag"), { target: { value: "2026-09-30" } });
    await nutzer.selectOptions(panel.getByLabelText("Herkunft"), "financingRound");
    const auswahl = await panel.findByLabelText("Finanzierungsrunde");
    await waitFor(() => expect(within(auswahl).getAllByRole("option").map((o) => schmal(o.textContent))).toContain("Runde 2 · 31.08.2026 · 8 · geltender Ausgangswert"));
    await nutzer.selectOptions(auswahl, runde1.id);
    const text = () => schmal(panel.getByRole("form").textContent);
    await waitFor(() => expect(text()).toContain("Anteilspreis Runde 1 (31.03.2026)"));
    for (const erwartet of [
      "Geltender Ausgangswert1.200,00 € seit 31.08.2026 · Runde 2", "Vergleichspreis8,00 € · geltender Ausgangswert (Runde 2 vom 31.08.2026)",
      "Anteile des Fonds laut Captable zum 30.09.2026", "Runde 1 vom 31.03.2026 ist älter als der geltende Ausgangswert vom 31.08.2026.",
    ]) expect(text()).toContain(erwartet);
    // Nicht qualifiziert und ohne Ausnahme: der Dialog sagt vor dem Speichern, dass nur die Prüfung gespeichert wird.
    expect(text()).toContain("Diese Runde wird nur als Prüfung gespeichert. Der Ausgangswert bleibt 1.200,00 € vom 31.08.2026.");
    expect(text()).toContain("Der Anteilspreis liegt nicht unter dem Vergleichspreis.");
    expect(panel.queryByLabelText("Ausgangswert in Fondswährung")).toBeNull();
    expect(screen.getByRole("button", { name: "Nur Prüfung speichern" })).toBeTruthy();
    await nutzer.click(panel.getByRole("button", { name: "Stichtag auf 31.03.2026 setzen" }));
    expect((panel.getByLabelText("Stichtag") as HTMLInputElement).value).toBe("2026-03-31");
    // Ausweg: als manuellen Ausgangswert mit dem Vorschlag erfassen.
    await nutzer.click(panel.getByRole("button", { name: "Als manuellen Ausgangswert erfassen" }));
    expect((panel.getByLabelText("Herkunft") as HTMLSelectElement).value).toBe("manual");
    expect((panel.getByLabelText("Ausgangswert in Fondswährung") as HTMLInputElement).value).toBe("1800.00");
    await nutzer.type(panel.getByLabelText("Begründung"), "Niedrigerer Preis trotz fehlender Qualifizierung.");
    await nutzer.click(screen.getByRole("button", { name: "Speichern" }));
    // Die Testhilfe gibt den Körper in den internen Feldnamen wieder (quelle, wert).
    await waitFor(() => expect(api.anfragen("POST", REFERENZ_API)[0]?.koerper).toMatchObject({ quelle: "manuell", wert: "1800.00" }));
  });

  it("übernimmt eine nicht qualifizierte Runde als markierte Ausnahme mit eigener Begründung (Issue #686)", async () => {
    const runde = { id: "00000000-0000-4000-8000-0000000000a1", organisationId: ORG_A, art: "eigenkapital", status: "abgeschlossen", bezeichnung: "Runde 1", datum: "2026-08-31", preisJeAnteil: "6.0000", positionen: [] };
    const vorschau = {
      round: { name: "Runde 1", date: "2026-08-31" }, previousRound: null, sharesAsOf: "2026-09-30", reference: null,
      previousSharePrice: null, referenceSharePrice: null, comparisonSource: null, referenceValue: null,
      lowerPrice: null, lowerThanReference: null, eligibleWithoutQualification: false,
      calculation: { shares: "50", sharePrice: "6.0000", proposedValue: "300.00", currency: "EUR", localCurrency: "EUR", rate: "1" },
    };
    const api = spieleApi({ ...antworten(), [RICHTLINIEN_API]: { koerper: [regel] }, [REFERENZ_API]: { koerper: [] }, [RUNDEN_API]: { koerper: { daten: [runde] } }, [VORSCHAU_API]: { koerper: vorschau }, [`POST ${REFERENZ_API}`]: { status: 201, koerper: { id: "x" } } });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Ausgangswert festlegen" }));
    const panel = within(await screen.findByRole("dialog", { name: "Ausgangswert festlegen" }));
    await waitFor(() => expect(schmal(panel.getByRole("form").textContent)).toContain("Diese Runde wird nur als Prüfung gespeichert."));
    await nutzer.click(panel.getByLabelText("Runde als Ausnahme übernehmen"));
    expect(schmal(panel.getByRole("form").textContent)).toContain("Wer sie setzt, kann Bewertungen auf diesem Ausgangswert nicht freigeben.");
    expect(panel.getByLabelText("Ausgangswert in Fondswährung")).toBeTruthy();
    await nutzer.type(panel.getByLabelText("Begründung der Ausnahme"), "Runde bildet den Wert trotz fehlender Prüfpunkte am besten ab.");
    await nutzer.click(screen.getByRole("button", { name: "Als Ausnahme übernehmen" }));
    // Die Testhilfe gibt den Körper in den internen Feldnamen wieder (runde statt round).
    await waitFor(() => expect(api.anfragen("POST", REFERENZ_API)[0]?.koerper).toMatchObject({ runde: { exception: true, qualified: false } }));
  });

  it("kennzeichnet einen Ausgangswert als Ausnahme in Historie, Liste und gespeichertem Bogen", async () => {
    const blatt = { ...bogen, referenceException: true, referenceExceptionJustification: "Runde bildet den Wert am besten ab.", referenceExceptionBy: "00000000-0000-4000-8000-000000000077" };
    const referenz = { id: "00000000-0000-4000-8000-0000000000c4", asOfDate: "2026-09-30", value: "300.00", source: "financingRound", justification: "Runde bildet den Wert am besten ab.",
      round: { roundId: "00000000-0000-4000-8000-0000000000a1", policyVersion: 1, qualified: false, eligible: false, exception: true, lowerPrice: null, checks: [] } };
    spieleApi({ ...antworten(blatt), [RICHTLINIEN_API]: { koerper: [regel] }, [REFERENZ_API]: { koerper: [referenz] }, [LISTE]: { koerper: { daten: [bewertungZeile("s1", "2026-09-30", "75000.00", "entwurf", { methode: "sonstige", begruendung: BEGRUENDUNG, bogen: blatt })] } } });
    rendereApp(URL);
    const nutzer = userEvent.setup();
    const tabelle = await screen.findByRole("table", { name: "Bewertungen mit Status und Verlauf" });
    expect(tabelle.textContent).toContain("Ausgangswert als Ausnahme");
    expect(await screen.findByText("Ausnahme: nicht qualifizierte Runde als Ausgangswert übernommen")).toBeTruthy();
    await nutzer.click(screen.getByRole("button", { name: /^Bewertungsbogen v1/ }));
    const dialog = await screen.findByRole("dialog", { name: /^Bewertungsbogen v1 · / });
    await within(dialog).findByRole("heading", { name: "Begründung der Ausnahme" });
    expect(schmal(dialog.textContent)).toContain("Nicht qualifizierte Runde, bewusst übernommen");
    expect(dialog.textContent).toContain("Runde bildet den Wert am besten ab.");
  });
});

describe("Bewertungsrichtlinie in der Verwaltung", () => {
  const versionen = [
    { version: 2, name: "Beispielbewertung neu", roundChecks: ["Sind Ausgabepreis und Konditionen belegt?"], criteria: [kriterium("liquidity", "Neuere Frage zur Liquidität", ["cash_position"])], allowLowerPriceReference: true, createdBy: "00000000-0000-4000-8000-000000000099", createdAt: "2026-11-02T09:00:00.000Z" },
    { version: 1, name: "Beispielbewertung", roundChecks: [], criteria: [BEOBACHTUNG], allowLowerPriceReference: false, createdBy: "00000000-0000-4000-8000-000000000099", createdAt: "2026-01-15T09:00:00.000Z" },
  ];

  it("kennzeichnet die aktive Version und öffnet jede Version lesend", async () => {
    spieleApi({ [RICHTLINIEN_API]: { koerper: versionen } });
    rendereApp("/administration?tab=kennzahlen");
    const nutzer = userEvent.setup();
    const liste = within(await screen.findByRole("list", { name: "Versionen der Bewertungsrichtlinie" }));
    const zeilen = liste.getAllByRole("listitem");
    expect(schmal(zeilen[0]!.textContent)).toContain("v2 · Beispielbewertung neu");
    expect(within(zeilen[0]!).getByText("Aktiv")).toBeTruthy();
    expect(within(zeilen[1]!).queryByText("Aktiv")).toBeNull();
    expect(screen.getByText(/Gespeicherte Bögen behalten ihre Version/)).toBeTruthy();
    await nutzer.click(liste.getByRole("button", { name: "Version 1 öffnen" }));
    const panel = within(await screen.findByRole("dialog", { name: "Bewertungsrichtlinie v1 · Beispielbewertung" }));
    const text = schmal(panel.getByRole("region", { name: "Inhalt der Version" }).textContent);
    for (const erwartet of ["Frühere Version", "15.01.2026", "Nicht zugelassen", BEOBACHTUNG.question, "0 % · Entwicklung dokumentiert", "Keine Prüfpunkte"]) expect(text).toContain(erwartet);
    expect(panel.queryByRole("textbox")).toBeNull();
    await nutzer.click(panel.getByRole("button", { name: "Als Vorlage für neue Version" }));
    const anlegen = within(await screen.findByRole("dialog", { name: "Bewertungsrichtlinie anlegen" }));
    expect((anlegen.getByLabelText("Name", { exact: true }) as HTMLInputElement).value).toBe("Beispielbewertung");
  });
});
