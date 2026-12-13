import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { Decimal } from "@carraway/rechenkern";
import { kontenAusVerteilung, ladeVerteilung } from "../berichte/daten";
import { kontoauszugAus, ladeKapitalkonten } from "../kapital/kontoauszug";
import { BEREICHE } from "../rechte/bereiche";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { aufrufe, grundbestand, ID } from "./hilfen-instrumente";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";

/** Ausgleich bei weiteren Closings (Issue #615): Entwurf, Freigabe, Kapitalkonten, Sperren, Rechte und Mitteilungen. Alle Daten sind erfunden. */

const { db, pool } = oeffneTestdb();
const dateien = new Map<string, Uint8Array>();
const t = erstelleTestApp(db, { speicher: { schreibe: async (k: string, b: Uint8Array) => void dateien.set(k, b), lese: async (k: string) => dateien.get(k)! } });
const sofort = aufrufe(t, { kapitalSofortFreigeben: true });
const { get, post } = aufrufe(t);
const F = ID.fonds;

const INV1 = "00000000-0000-4000-8000-0000000000b1";
const INV2 = "00000000-0000-4000-8000-0000000000b2";
const INV3 = "00000000-0000-4000-8000-0000000000b3";
const INV4 = "00000000-0000-4000-8000-0000000000b4";
const zugangsPfad = `/fonds/${F}/investorenzugaenge`;

const erfasser = person("ag-erfasser", { rollen: { [F]: "bearbeiter" } });
const pruefer1 = person("ag-pruefer-1", { rollen: { [F]: "freigeber" } });
const pruefer2 = person("ag-pruefer-2", { rollen: { [F]: "freigeber" } });
const betrachter = person("ag-betrachter", { rollen: { [F]: "betrachter" } });
const fremd = person("ag-fremd", { rollen: { [ID.anderer]: "verwalter" } });

const fehler = async (antwort: Response) => (await json(antwort)).error.code as string;
const freigeben = async (entwurfId: string) => {
  expect((await post(`/funds/${F}/capital-drafts/${entwurfId}/approve`, undefined, pruefer1)).status).toBe(201);
  const zweite = await post(`/funds/${F}/capital-drafts/${entwurfId}/approve`, undefined, pruefer2);
  const daten = await json(zweite);
  expect(zweite.status, JSON.stringify(daten)).toBe(201);
  return daten;
};
const uebersicht = async () => json(await get(`/funds/${F}/equalizations`, betrachter));
const letztesClosing = async () => {
  const closings = (await uebersicht()).closings as { id: string; canEqualize: boolean }[];
  return closings[closings.length - 1]!.id;
};
const konten = async (stichtag = "2026-12-31") => {
  const k = kontenAusVerteilung(await ladeVerteilung(db, F, stichtag, undefined), null);
  return Object.fromEntries(k.map((x) => [x.organisationId, x]));
};
const summe = (werte: string[]) => werte.reduce((a, b) => a.plus(b), new Decimal(0)).toFixed(2);
const eingabe = (closingId: string, zusatz: object = {}) => ({ closingId, valueDate: "2026-06-15", interest: { rate: "0.04", method: "act/365", to: "2026-06-01", basis: "calls" }, ...zusatz });

let abruf1 = "";
let kosten1 = "";

beforeEach(async () => {
  dateien.clear();
  await grundbestand(db);
  await db.insert(s.organisation).values([
    { id: INV1, name: "Investor Eins Beispiel", art: "investor" },
    { id: INV2, name: "Investor Zwei Beispiel", art: "investor" },
    { id: INV3, name: "Investor Drei Beispiel", art: "investor" },
    { id: INV4, name: "Investor Vier Beispiel", art: "investor" },
  ]);
  for (const p of [erfasser, pruefer1, pruefer2, betrachter, fremd]) await legePersonAn(db, p);
  // Erstes Closing 6 und 4 Millionen, ein Abruf über 1 Million (voll eingezahlt) und Fondskosten über 10.000.
  expect((await sofort.post(`${zugangsPfad}/zeichnungen`, { zeichnungen: [{ organisationId: INV1, zusage: "6000000" }, { organisationId: INV2, zusage: "4000000" }] })).status).toBe(201);
  abruf1 = (await json(await sofort.post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2026-05-01", amount: "1000000" }))).movement.id;
  for (const [org, betrag] of [[INV1, "600000"], [INV2, "400000"]] as const) {
    expect((await sofort.post(`/fondsbewegungen/${abruf1}/zahlungen`, { organisationId: org, betrag, valuta: "2026-05-10" })).status).toBe(201);
  }
  const kosten = await sofort.post(`/funds/${F}/fees-and-expenses`, { type: "fund_expense", valueDate: "2026-05-15", amount: "10000" });
  expect(kosten.status).toBe(201);
  kosten1 = ((await db.select({ id: s.fondsKosten.id }).from(s.fondsKosten))[0]!).id;
  // Weiteres Closing: ein neuer Investor mit 5 Millionen ab 1. Juni.
  expect((await sofort.post(`${zugangsPfad}/closings`, { wirksamAm: "2026-06-01", zusagen: [{ organisationId: INV3, zusage: "5000000", ausgleich: { betrag: "334000", datum: "2026-06-15" } }] })).status).toBe(201);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Ausgleich bei weiteren Closings", () => {
  it("rechnet die Vorschau, bucht erst nach der Freigabe und gleicht die Kapitalkonten auf den Cent aus", async () => {
    const closingId = await letztesClosing();
    expect((await uebersicht()).closings).toEqual([expect.objectContaining({ id: closingId, canEqualize: true, equalizations: [] })]);
    const vorher = await konten();

    const vorschau = await post(`/funds/${F}/equalizations/preview`, eingabe(closingId), erfasser);
    expect(vorschau.status).toBe(200);
    const r = await json(vorschau);
    const je = Object.fromEntries((r.investors as { organizationId: string }[]).map((i) => [i.organizationId, i])) as Record<string, Record<string, string>>;
    // 1.000.000 nach 6:4:5 = 400.000 / 266.666,67 / 333.333,33; Kosten 10.000 = 4.000 / 2.666,67 / 3.333,33.
    expect(je[INV1]).toMatchObject({ capitalEqualization: "-200000.00", costEqualization: "-2000.00", agreedEqualization: null });
    expect(je[INV2]).toMatchObject({ capitalEqualization: "-133333.33", costEqualization: "-1333.33" });
    expect(je[INV3]).toMatchObject({ capitalEqualization: "333333.33", costEqualization: "3333.33", agreedEqualization: "334000.00" });
    // Zins: 333.333,33 × 31/365 × 0,04 = 1.132,42, verteilt an die Empfänger nach ihrer Differenz (größter Rest).
    expect(je[INV3]!.equalizationInterest).toBe("1132.42");
    expect(summe(Object.values(je).map((i) => i.equalizationInterest!))).toBe("0.00");
    expect(je[INV3]!.payment).toBe("334465.75");
    expect(r.amount).toBe("334465.75");
    expect(r.equalizationEntries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: abruf1, type: "capital_call", interestFormula: "31 / 365 × 0.04" }),
      expect.objectContaining({ id: kosten1, type: "cost", interestFormula: null }),
    ]));

    // Entwurf: keine Buchung, Kapitalkonten unverändert.
    const entwurf = (await json(await post(`/funds/${F}/equalizations`, eingabe(closingId, { remark: "Ausgleich zweites Closing" }), erfasser))).draft;
    expect(entwurf).toMatchObject({ type: "equalization", amount: "334465.75", status: "draft" });
    expect(Number((await db.execute(sql`SELECT count(*)::int AS n FROM fonds_ausgleich`)).rows[0]!.n)).toBe(0);
    expect(await konten()).toEqual(vorher);
    expect((await uebersicht()).closings[0]).toMatchObject({ draftId: entwurf.id, canEqualize: false });
    expect(await fehler(await post(`/funds/${F}/equalizations`, eingabe(closingId), erfasser))).toBe("equalization_draft_exists");

    // Nach der ersten von zwei Freigaben ist noch nichts gebucht.
    expect((await post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer1)).status).toBe(201);
    expect(Number((await db.execute(sql`SELECT count(*)::int AS n FROM fonds_ausgleich`)).rows[0]!.n)).toBe(0);
    expect(await konten()).toEqual(vorher);
    const zweite = await post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer2);
    expect(zweite.status).toBe(201);
    const gebucht = await json(zweite);
    expect(gebucht).toMatchObject({ posted: true, draft: { status: "approved" } });
    const nachher = await konten();
    expect(nachher[INV1]).toMatchObject({ abgerufen: "400000.00", eingezahlt: "400000.00", offen: "0.00", fondskosten: "4000.00", ausgleichKapital: "-200000.00", ausgleichKosten: "-2000.00" });
    expect(nachher[INV2]).toMatchObject({ abgerufen: "266666.67", eingezahlt: "266666.67", offen: "0.00", fondskosten: "2666.67" });
    expect(nachher[INV3]).toMatchObject({ abgerufen: "333333.33", eingezahlt: "333333.33", offen: "0.00", fondskosten: "3333.33", ausgleichszins: "1132.42" });
    // Summen vor und nach dem Ausgleich: der Fonds bleibt gleich, nur die Verteilung ändert sich.
    for (const feld of ["abgerufen", "eingezahlt", "offen", "fondskosten"] as const) {
      expect(summe(Object.values(nachher).map((k) => k[feld]))).toBe(summe(Object.values(vorher).map((k) => k[feld])));
    }
    expect(summe(Object.values(nachher).map((k) => k.ausgleichszins))).toBe("0.00");
    // Offene Zusage: 6 Mio. − 400.000; der Ausgleich ist kein wieder abrufbarer Betrag.
    expect(nachher[INV1]).toMatchObject({ offeneZusage: "5600000.00", wiederabrufbar: "0.00" });

    // Kapitalkonten der API und Auszug tragen den Ausgleich.
    const api = await json(await get(`/funds/${F}/capital-accounts?asOf=2026-12-31`, betrachter));
    // Die Testschicht liefert diesen Pfad mit internen Namen (siehe fonds-fixtures.ts).
    expect(api.konten.find((k: { organisationId: string }) => k.organisationId === INV3)).toMatchObject({ ausgleichKapital: "333333.33", ausgleichKosten: "3333.33", ausgleichszins: "1132.42" });
    // Der Rechenweg des Kapitalkontos nennt die Ausgleichsteile.
    const rechenweg = api.konten.find((k: { organisationId: string }) => k.organisationId === INV3).schritte as { bezeichnung: string; wert: string }[];
    expect(rechenweg.filter((r) => /Ausgleich/.test(r.bezeichnung)).map((r) => r.wert)).toEqual(expect.arrayContaining(["333333.33", "3333.33", "1132.42"]));
    const auszug = kontoauszugAus(await db.transaction((tx) => ladeKapitalkonten(tx, F, "2026-12-31", undefined)), new Date(), [INV1]);
    expect(auszug.konten[0]!.zeilen.filter((z) => z.gruppe === "ausgleich")).toEqual([
      { art: "ausgleichKapital", gruppe: "ausgleich", betrag: "-200000.00" },
      { art: "ausgleichKosten", gruppe: "ausgleich", betrag: "-2000.00" },
      { art: "ausgleichszins", gruppe: "ausgleich", betrag: "-679.45" },
    ]);

    // Änderungsprotokoll mit Fonds
    const protokoll = await db.execute<{ fonds_id: string | null }>(sql`SELECT fonds_id FROM aenderung WHERE tabelle = 'fonds_ausgleich'`);
    expect(protokoll.rows.length).toBeGreaterThan(0);
    expect(protokoll.rows.every((z) => z.fonds_id === F)).toBe(true);
    // Übersicht: gebucht, stornierbar, kein neuer Ausgleich
    expect((await uebersicht()).closings[0]).toMatchObject({ canEqualize: false, equalizations: [expect.objectContaining({ amount: "334465.75", canReverse: true, reversed: null })] });
    expect(await fehler(await post(`/funds/${F}/equalizations/preview`, eingabe(closingId), erfasser))).toBe("equalization_exists");
  });

  it("sperrt Storno und Korrektur des Closings und das Storno ausgeglichener Buchungen", async () => {
    const closingId = await letztesClosing();
    const entwurf = (await json(await post(`/funds/${F}/equalizations`, eingabe(closingId), erfasser))).draft;
    expect((await json(await sofort.get(zugangsPfad))).closings[0]).toMatchObject({ ausgleichGebucht: false, ausgleichEntwurf: true });
    // Offener Entwurf sperrt bereits das Storno des Closings.
    expect(await fehler(await sofort.post(`${zugangsPfad}/closings/${closingId}/storno`, { grund: "Test" }))).toBe("lp_closing_equalization_draft");
    await freigeben(entwurf.id);
    expect(await fehler(await sofort.post(`${zugangsPfad}/closings/${closingId}/storno`, { grund: "Test" }))).toBe("lp_closing_equalization_posted");
    const korrektur = { wirksamAm: "2026-06-01", zusagen: [{ organisationId: INV3, zusage: "4000000" }], grund: "Zusage falsch" };
    expect(await fehler(await sofort.post(`${zugangsPfad}/closings/${closingId}/korrektur`, korrektur))).toBe("lp_closing_equalization_posted");
    // Zahlungen auf den ausgeglichenen Abruf und rückwirkende Abrufe oder Kosten vor dem Closing sind gesperrt.
    const zahlungId = ((await db.select({ id: s.lpZahlung.id }).from(s.lpZahlung).where(sql`organisation_id = ${INV1}`))[0]!).id;
    expect(await fehler(await post(`/fondsbewegungen/${abruf1}/zahlungen/storno`, { zahlungId, valuta: "2026-06-20", grund: "Test" }, erfasser))).toBe("booking_in_equalization");
    expect(await fehler(await post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2026-05-20", amount: "1000" }, erfasser))).toBe("booking_before_equalization");
    expect(await fehler(await post(`/funds/${F}/fees-and-expenses`, { type: "fund_expense", valueDate: "2026-05-20", amount: "100" }, erfasser))).toBe("booking_before_equalization");
    expect((await post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2026-06-20", amount: "1000" }, erfasser)).status).toBe(201);
    // Abruf und Kosten, die der Ausgleich neu verteilt hat, lassen sich nicht stornieren.
    expect(await fehler(await post(`/fund-movements/${abruf1}/reverse`, { reason: "Test" }, erfasser))).toBe("booking_in_equalization");
    expect(await fehler(await post(`/funds/${F}/fees-and-expenses/${kosten1}/reverse`, { reason: "Test" }, erfasser))).toBe("booking_in_equalization");

    // Storno des Ausgleichs über die Freigabe: danach gilt die Verteilung vor dem Ausgleich wieder.
    const ausgleichId = (await uebersicht()).closings[0].equalizations[0].id as string;
    const storno = (await json(await post(`/funds/${F}/equalizations/${ausgleichId}/reverse`, { reason: "Satz falsch", valueDate: "2026-06-20" }, erfasser))).draft;
    expect(storno).toMatchObject({ type: "equalization_reversal", amount: "-334465.75" });
    expect((await konten())[INV1]!.abgerufen).toBe("400000.00");
    await freigeben(storno.id);
    const k = await konten();
    expect(k[INV1]).toMatchObject({ abgerufen: "600000.00", eingezahlt: "600000.00", fondskosten: "6000.00", ausgleichKapital: "0.00", ausgleichszins: "0.00" });
    expect(k[INV3]).toMatchObject({ abgerufen: "0.00", eingezahlt: "0.00", fondskosten: "0.00" });
    expect((await uebersicht()).closings[0]).toMatchObject({ canEqualize: true, equalizations: [expect.objectContaining({ reversed: expect.objectContaining({ valueDate: "2026-06-20", reason: "Satz falsch" }), canReverse: false })] });
    // Nach dem Storno sind die Buchungen wieder frei; ein neuer Ausgleich (ohne Zins) ist möglich.
    const neu = (await json(await post(`/funds/${F}/equalizations`, { closingId, valueDate: "2026-06-25" }, erfasser))).draft;
    expect(neu.amount).toBe("333333.33");
  });

  it("storniert ein Closing erst nach dem Storno seines Ausgleichs, ohne Kaskade (Issue #661)", async () => {
    const closingId = await letztesClosing();
    await freigeben((await json(await post(`/funds/${F}/equalizations`, eingabe(closingId), erfasser))).draft.id);
    // Die Übersicht der Zugänge nennt den Grund, warum Storno und Korrektur gesperrt sind.
    const zugaenge = async () => (await json(await sofort.get(zugangsPfad))).closings[0] as { stornierbar: boolean; ausgleichGebucht: boolean; ausgleichEntwurf: boolean };
    expect(await zugaenge()).toMatchObject({ stornierbar: true, ausgleichGebucht: true, ausgleichEntwurf: false });
    const gesperrt = await sofort.post(`${zugangsPfad}/closings/${closingId}/storno`, { grund: "Test" });
    expect((await json(gesperrt)).error).toMatchObject({ code: "lp_closing_equalization_posted", message: expect.stringContaining("Reverse the equalization first") });
    // Das Storno des Closings nimmt den Ausgleich nicht mit; der Ausgleich hat seine eigene Freigabe.
    const ausgleichId = (await uebersicht()).closings[0].equalizations[0].id as string;
    const storno = (await json(await post(`/funds/${F}/equalizations/${ausgleichId}/reverse`, { reason: "Closing falsch", valueDate: "2026-06-20" }, erfasser))).draft;
    // Solange der Storno des Ausgleichs auf Freigabe wartet, gilt der Ausgleich.
    expect(await fehler(await sofort.post(`${zugangsPfad}/closings/${closingId}/storno`, { grund: "Test" }))).toBe("lp_closing_equalization_posted");
    await freigeben(storno.id);
    expect(await zugaenge()).toMatchObject({ stornierbar: true, ausgleichGebucht: false, ausgleichEntwurf: false });
    // Danach lässt sich das Closing stornieren, obwohl Ausgleich und Storno nach dem Wirksamkeitsdatum valutieren.
    await new Promise((r) => setTimeout(r, 20));
    const vorStorno = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 20));
    const antwort = await sofort.post(`${zugangsPfad}/closings/${closingId}/storno`, { grund: "Zusage falsch" });
    expect(antwort.status, JSON.stringify(await json(antwort.clone()))).toBe(200);
    const k = await konten();
    expect(k[INV1]).toMatchObject({ abgerufen: "600000.00", eingezahlt: "600000.00", fondskosten: "6000.00", ausgleichKapital: "0.00" });
    expect(k[INV3]).toBeUndefined();
    // Auch zwischen Ausgleich und seinem Storno: Mit dem Closing fällt der Ausgleich heraus, die Konten gehen auf; der Investor des Closings hat kein Konto.
    const zwischen = await konten("2026-06-17");
    expect(Object.keys(zwischen).sort()).toEqual([INV1, INV2]);
    expect(zwischen[INV1]).toMatchObject({ abgerufen: "600000.00", eingezahlt: "600000.00", fondskosten: "6000.00", ausgleichKapital: "0.00", ausgleichszins: "0.00" });
    expect(summe(Object.values(zwischen).map((x) => x.abgerufen))).toBe("1000000.00");
    // Der Wissensstand vor dem Storno des Closings zeigt den Ausgleich zwischen Buchung und Storno weiter.
    const frueher = Object.fromEntries(kontenAusVerteilung(await ladeVerteilung(db, F, "2026-06-17", vorStorno), null).map((x) => [x.organisationId, x]));
    expect(frueher[INV3]).toMatchObject({ abgerufen: "333333.33", ausgleichKapital: "333333.33" });
    expect(frueher[INV1]).toMatchObject({ abgerufen: "400000.00", ausgleichKapital: "-200000.00" });
    // Ein neues Closing zum alten Datum ist wieder möglich; das aufgehobene Paar sperrt es nicht.
    expect((await sofort.post(`${zugangsPfad}/closings`, { wirksamAm: "2026-06-01", zusagen: [{ organisationId: INV3, zusage: "4000000" }] })).status).toBe(201);
  });

  it("korrigiert ein Closing nach dem Storno seines Ausgleichs", async () => {
    const closingId = await letztesClosing();
    await freigeben((await json(await post(`/funds/${F}/equalizations`, eingabe(closingId), erfasser))).draft.id);
    const ausgleichId = (await uebersicht()).closings[0].equalizations[0].id as string;
    await freigeben((await json(await post(`/funds/${F}/equalizations/${ausgleichId}/reverse`, { reason: "Closing falsch", valueDate: "2026-06-20" }, erfasser))).draft.id);
    const korrektur = await sofort.post(`${zugangsPfad}/closings/${closingId}/korrektur`, { wirksamAm: "2026-06-01", zusagen: [{ organisationId: INV3, zusage: "4000000" }], grund: "Zusage falsch" });
    expect(korrektur.status, JSON.stringify(await json(korrektur.clone()))).toBe(201);
    // Für das neue Closing ist ein neuer Ausgleich möglich.
    const neu = await letztesClosing();
    expect(neu).not.toBe(closingId);
    expect((await post(`/funds/${F}/equalizations/preview`, { closingId: neu, valueDate: "2026-06-25" }, erfasser)).status).toBe(200);
  });

  it("gleicht ein zweites weiteres Closing auf Grundlage des ersten Ausgleichs aus", async () => {
    await freigeben((await json(await post(`/funds/${F}/equalizations`, { closingId: await letztesClosing(), valueDate: "2026-06-15" }, erfasser))).draft.id);
    expect((await sofort.post(`${zugangsPfad}/closings`, { wirksamAm: "2026-07-01", zusagen: [{ organisationId: INV4, zusage: "3000000" }] })).status).toBe(201);
    const zweites = await letztesClosing();
    // Der erste Ausgleich lässt sich nicht mehr stornieren, ein späteres Closing baut darauf auf.
    const erster = (await uebersicht()).closings[0].equalizations[0];
    expect(erster.canReverse).toBe(false);
    expect(await fehler(await post(`/funds/${F}/equalizations/${erster.id}/reverse`, { reason: "Test" }, erfasser))).toBe("equalization_closing_not_latest");

    const r = await json(await post(`/funds/${F}/equalizations/preview`, { closingId: zweites, valueDate: "2026-07-15" }, erfasser));
    const kapital = Object.fromEntries((r.investors as { organizationId: string; capitalEqualization: string }[]).map((i) => [i.organizationId, i.capitalEqualization]));
    // 1.000.000 nach 6:4:5:3 = 333.333,33 / 222.222,22 / 277.777,78 / 166.666,67, ausgehend von 400.000 / 266.666,67 / 333.333,33 / 0.
    expect(kapital).toEqual({ [INV1]: "-66666.67", [INV2]: "-44444.45", [INV3]: "-55555.55", [INV4]: "166666.67" });
    await freigeben((await json(await post(`/funds/${F}/equalizations`, { closingId: zweites, valueDate: "2026-07-15" }, erfasser))).draft.id);
    const k = await konten();
    expect([INV1, INV2, INV3, INV4].map((o) => k[o]!.abgerufen)).toEqual(["333333.33", "222222.22", "277777.78", "166666.67"]);
    expect([INV1, INV2, INV3, INV4].map((o) => k[o]!.fondskosten)).toEqual(["3333.33", "2222.22", "2777.78", "1666.67"]);
    expect(summe(Object.values(k).map((x) => x.abgerufen))).toBe("1000000.00");
    expect(summe(Object.values(k).map((x) => x.eingezahlt))).toBe("1000000.00");
    expect(summe(Object.values(k).map((x) => x.fondskosten))).toBe("10000.00");
  });

  it("lehnt einen Ausgleich ab, solange Empfänger offene Abrufbeträge haben", async () => {
    const zahlungId = ((await db.select({ id: s.lpZahlung.id }).from(s.lpZahlung).where(sql`organisation_id = ${INV2}`))[0]!).id;
    expect((await sofort.post(`/fondsbewegungen/${abruf1}/zahlungen/storno`, { zahlungId, valuta: "2026-06-10", grund: "Rückläufer" })).status).toBe(201);
    const antwort = await post(`/funds/${F}/equalizations/preview`, eingabe(await letztesClosing()), erfasser);
    expect(antwort.status).toBe(409);
    expect(await fehler(antwort)).toBe("equalization_open_calls");
  });

  it("führt den Ausgleich in den Stand späterer Abrufmitteilungen", async () => {
    await freigeben((await json(await post(`/funds/${F}/equalizations`, eingabe(await letztesClosing()), erfasser))).draft.id);
    const abruf2 = (await json(await sofort.post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2026-07-01", amount: "150000" }))).movement.id;
    const pdf = await post(`/funds/${F}/movements/${abruf2}/notices/preview`, { language: "de", organizationId: INV1 }, betrachter);
    expect(pdf.status).toBe(200);
    const { extractText, getDocumentProxy } = await import("unpdf");
    const text = (await extractText(await getDocumentProxy(new Uint8Array(await pdf.arrayBuffer())), { mergePages: true })).text.replace(/\s+/g, " ");
    // 400.000 nach dem Ausgleich plus 60.000 aus dem neuen Abruf (6/15 von 150.000)
    expect(text).toContain("460.000,00");
  });

  it("prüft Rechte je Fonds und Bereich serverseitig", async () => {
    const closingId = await letztesClosing();
    expect((await get(`/funds/${F}/equalizations`, betrachter)).status).toBe(200);
    expect((await post(`/funds/${F}/equalizations/preview`, eingabe(closingId), betrachter)).status).toBe(403);
    expect((await post(`/funds/${F}/equalizations`, eingabe(closingId), betrachter)).status).toBe(403);
    // Verwalter eines anderen Fonds: kein Zugriff auf diesen Fonds
    expect((await get(`/funds/${F}/equalizations`, fremd)).status).toBe(403);
    expect((await post(`/funds/${F}/equalizations`, eingabe(closingId), fremd)).status).toBe(403);
    // Das Closing gehört zu einem anderen Fonds als der Pfad
    expect((await post(`/funds/${ID.anderer}/equalizations/preview`, eingabe(closingId), fremd)).status).toBe(404);
    // Bearbeiter des Fonds ohne den Bereich Finanzen
    const ohneFinanzen = person("ag-ohne-finanzen");
    const personId = await legePersonAn(db, ohneFinanzen);
    const [rolle] = await db.insert(s.rechterolle).values({ name: "Ohne Finanzen", bereiche: BEREICHE.filter((b) => b !== "finanzen") }).returning();
    const [gruppe] = await db.insert(s.nutzergruppe).values({ name: "Fonds Eins", stufe: "bearbeiter", fondsBeschraenkt: true }).returning();
    await db.insert(s.nutzergruppeRolle).values({ gruppeId: gruppe!.id, rolleId: rolle!.id });
    await db.insert(s.nutzergruppeFonds).values({ gruppeId: gruppe!.id, fondsId: F });
    await db.insert(s.nutzergruppeMitglied).values({ gruppeId: gruppe!.id, benutzerId: personId });
    expect((await get(`/funds/${F}/equalizations`, ohneFinanzen)).status).toBe(403);
    expect((await post(`/funds/${F}/equalizations/preview`, eingabe(closingId), ohneFinanzen)).status).toBe(403);
    // Die Freigabe verlangt eine andere Person als den Erfasser.
    const entwurf = (await json(await post(`/funds/${F}/equalizations`, eingabe(closingId), pruefer1))).draft;
    expect(await fehler(await post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer1))).toBe("four_eyes_violated");
  });

  it("erzeugt Mitteilungen mit Rechenweg; die Urheber des Entwurfs geben sie nicht frei", async () => {
    const closingId = await letztesClosing();
    const pruefer3 = person("ag-pruefer-3", { rollen: { [F]: "freigeber" } });
    await legePersonAn(db, pruefer3);
    // Ein Freigeber erfasst, zwei andere geben frei.
    const entwurf = (await json(await post(`/funds/${F}/equalizations`, eingabe(closingId), pruefer1))).draft;
    expect((await post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer2)).status).toBe(201);
    expect((await post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer3)).status).toBe(201);
    const ausgleichId = (await uebersicht()).closings[0].equalizations[0].id as string;
    const vorschau = await post(`/funds/${F}/equalizations/${ausgleichId}/notices/preview`, { language: "de", organizationId: INV3 }, betrachter);
    expect(vorschau.status).toBe(200);
    expect(vorschau.headers.get("content-type")).toBe("application/pdf");
    expect((await post(`/funds/${F}/equalizations/${ausgleichId}/notices/approve`, { language: "de" }, betrachter)).status).toBe(403);
    expect(await fehler(await post(`/funds/${F}/equalizations/${ausgleichId}/notices/approve`, { language: "de" }, pruefer1))).toBe("four_eyes_violated");
    const frei = await post(`/funds/${F}/equalizations/${ausgleichId}/notices/approve`, { language: "en" }, pruefer2);
    expect(frei.status).toBe(201);
    const ergebnis = await json(frei);
    expect(ergebnis.count).toBe(3);
    const fuerNeuen = ergebnis.investorNotices.find((m: { organization: { id: string } }) => m.organization.id === INV3);
    expect(fuerNeuen).toMatchObject({ amount: "334465.75" });
    expect(await fehler(await post(`/funds/${F}/equalizations/${ausgleichId}/notices/approve`, { language: "de" }, pruefer3))).toBe("equalization_notices_exist");
    const datei = await get(`/funds/${F}/equalizations/notices/${fuerNeuen.id}/file?asOf=2026-12-31&knowledgeDate=${encodeURIComponent(new Date().toISOString())}`, betrachter);
    expect(datei.status).toBe(200);
    expect((await uebersicht()).closings[0].equalizations[0].investorNotices).toHaveLength(3);
    const protokoll = await db.execute<{ fonds_id: string | null }>(sql`SELECT fonds_id FROM aenderung WHERE tabelle = 'fonds_ausgleich_mitteilung' AND aktion = 'anlegen'`);
    expect(protokoll.rows).toHaveLength(3);
    expect(protokoll.rows.every((z) => z.fonds_id === F)).toBe(true);
  });
});
