import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { BEREICHE } from "../rechte/bereiche";
import { ladeKapitalstand } from "../instrumente/kapitalstand";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";
import { leeren, oeffneTestdb } from "./hilfen";
import { aufrufe, BANKVERBINDUNG, ID, json } from "./hilfen-instrumente";

/** Vier-Augen-Freigabe für Kapitalbuchungen (Issue #611). Alle Daten sind erfunden. */

const { db, pool } = oeffneTestdb();
const { get, post, patch } = aufrufe(erstelleTestApp(db, { speicher: { schreibe: async () => {}, lese: async () => new Uint8Array() } }));
const F = ID.fonds;

/** Erfasst und hätte selbst die Rolle Freigeber: die Freigabe scheitert am Vier-Augen-Prinzip, nicht an der Rolle. */
const erfasser = person("kb-erfasser", { rollen: { [F]: "freigeber" } });
const zweiter = person("kb-zweiter", { rollen: { [F]: "bearbeiter" } });
const pruefer1 = person("kb-pruefer-1", { rollen: { [F]: "freigeber" } });
const pruefer2 = person("kb-pruefer-2", { rollen: { [F]: "freigeber" } });
const betrachter = person("kb-betrachter", { rollen: { [F]: "betrachter" } });

const abruf = (koerper: Record<string, unknown> = {}, als = erfasser) =>
  post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2025-01-01", dueDate: "2025-02-01", amount: "200000", ...koerper }, als);
const freigeben = (entwurfId: string, als: typeof pruefer1) => post(`/funds/${F}/capital-drafts/${entwurfId}/approve`, undefined, als);
const entwuerfe = async (status = "open") => (await json(await get(`/funds/${F}/capital-drafts?status=${status}`))).drafts as { id: string; status: string; type: string }[];
const abgerufen = async () => (await ladeKapitalstand(db, F, "2025-12-31")).fonds.abgerufen;
const fehler = async (antwort: Response) => (await json(antwort)).error.code as string;
const anzahl = async (tabelle: string) => Number((await db.execute(sql.raw(`SELECT count(*)::int AS n FROM ${tabelle}`))).rows[0]!.n);

beforeEach(async () => {
  await leeren(db);
  await db.insert(s.fonds).values({ ...BANKVERBINDUNG, id: F, name: "Beispielfonds", kurzname: "BF", vintage: 2024, zeichnungskapital: "1000000" });
  await db.insert(s.organisation).values([{ id: ID.orgA, name: "Investor A", art: "investor" }, { id: ID.orgB, name: "Investor B", art: "investor" }]);
  await db.insert(s.fondsZeichnung).values([ID.orgA, ID.orgB].map((organisationId) => ({ fondsId: F, organisationId, zusage: "500000", anteil: "0.5" })));
  for (const p of [erfasser, zweiter, pruefer1, pruefer2, betrachter]) await legePersonAn(db, p);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Kapitalbuchungen mit Vier-Augen-Freigabe", () => {
  it("bucht erst nach zwei Freigaben anderer Personen; vorher zählt der Entwurf nicht", async () => {
    const entwurf = (await json(await abruf())).draft;
    expect(entwurf).toMatchObject({ status: "draft", approvalsRequired: 2, createdByName: erfasser.name });
    expect(await abgerufen()).toBe("0.00");
    expect(await anzahl("fonds_bewegung")).toBe(0);
    const erste = await freigeben(entwurf.id, pruefer1);
    expect(erste.status).toBe(201);
    expect(await json(erste)).toMatchObject({ posted: false, draft: { status: "draft", approvals: [expect.objectContaining({ name: pruefer1.name })] } });
    expect(await abgerufen()).toBe("0.00");
    const zweite = await json(await freigeben(entwurf.id, pruefer2));
    expect(zweite).toMatchObject({ posted: true, draft: { status: "approved", resultId: expect.any(String) }, posting: { type: "capital_call", amount: "200000.00" } });
    expect(await abgerufen()).toBe("200000.00");
    expect(await entwuerfe()).toHaveLength(0);
    expect((await entwuerfe("all"))[0]).toMatchObject({ id: entwurf.id, status: "approved" });
    // Protokoll: anlegen, teilfreigeben, freigeben am Entwurf; die gebuchte Bewegung mit eigener Zeile
    const zeilen = await db.execute<{ aktion: string }>(sql`SELECT aktion FROM aenderung WHERE tabelle = 'kapitalbuchung_entwurf' ORDER BY am, id`);
    expect(zeilen.rows.map((z) => z.aktion)).toEqual(["anlegen", "teilfreigeben", "freigeben"]);
  });

  it("der Erfasser kann nicht freigeben, dieselbe Person nicht zweimal, ein Bearbeiter gar nicht", async () => {
    const entwurf = (await json(await abruf())).draft;
    const selbst = await freigeben(entwurf.id, erfasser);
    expect(selbst.status).toBe(409);
    expect(await fehler(selbst)).toBe("four_eyes_violated");
    expect((await freigeben(entwurf.id, zweiter)).status).toBe(403);
    expect((await freigeben(entwurf.id, betrachter)).status).toBe(403);
    expect((await freigeben(entwurf.id, pruefer1)).status).toBe(201);
    const nochmal = await freigeben(entwurf.id, pruefer1);
    expect(nochmal.status).toBe(409);
    expect(await fehler(nochmal)).toBe("four_eyes_violated");
    expect(await abgerufen()).toBe("0.00");
    expect((await post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2025-01-01", amount: "1" }, betrachter)).status).toBe(403);
  });

  it("bucht nicht, wenn sich die Aufteilung je Investor seit der Erfassung geändert hat; der Entwurf bleibt offen", async () => {
    const entwurf = (await json(await abruf())).draft;
    expect(entwurf.reviewedValues).toMatchObject({ valueDate: "2025-01-01", amount: "200000.00", allocations: expect.arrayContaining([expect.objectContaining({ organizationId: ID.orgA, amount: "100000.00", investor: "Investor A" })]) });
    expect((await freigeben(entwurf.id, pruefer1)).status).toBe(201);
    await db.update(s.fondsZeichnung).set({ zusage: "600000", anteil: "0.6" }).where(sql`organisation_id = ${ID.orgA}`);
    await db.update(s.fondsZeichnung).set({ zusage: "400000", anteil: "0.4" }).where(sql`organisation_id = ${ID.orgB}`);
    const zweite = await freigeben(entwurf.id, pruefer2);
    expect(zweite.status).toBe(409);
    expect(await fehler(zweite)).toBe("capital_draft_outdated");
    expect(await anzahl("fonds_bewegung")).toBe(0);
    expect(await anzahl("abruf_anteil")).toBe(0);
    expect((await entwuerfe())[0]).toMatchObject({ id: entwurf.id, status: "draft" });
  });

  it("zwei gleichzeitige letzte Freigaben buchen genau einmal", async () => {
    await db.update(s.fonds).set({ kapitalfreigaben: 1 });
    const entwurf = (await json(await abruf())).draft;
    const antworten = await Promise.all([freigeben(entwurf.id, pruefer1), freigeben(entwurf.id, pruefer2)]);
    expect(antworten.map((a) => a.status).sort()).toEqual([201, 409]);
    const abgelehnt = antworten.find((a) => a.status === 409)!;
    expect(await fehler(abgelehnt)).toBe("capital_draft_status_invalid");
    expect(await anzahl("fonds_bewegung")).toBe(1);
    expect(await abgerufen()).toBe("200000.00");
  });

  it("frühere Bearbeiter eines Entwurfs dürfen nicht freigeben; eine Änderung setzt Teilfreigaben zurück", async () => {
    const entwurf = (await json(await abruf())).draft;
    expect((await freigeben(entwurf.id, pruefer1)).status).toBe(201);
    const geaendert = await patch(`/funds/${F}/capital-drafts/${entwurf.id}`, { amount: "150000" }, zweiter);
    expect(geaendert.status).toBe(200);
    expect((await json(geaendert)).draft).toMatchObject({ amount: "150000.00", approvals: [], createdByName: zweiter.name, draftAuthors: [expect.any(String)] });
    const alsFrueherer = await freigeben(entwurf.id, erfasser);
    expect(await fehler(alsFrueherer)).toBe("four_eyes_violated");
    expect((await freigeben(entwurf.id, pruefer1)).status).toBe(201);
    expect((await freigeben(entwurf.id, pruefer2)).status).toBe(201);
    expect(await abgerufen()).toBe("150000.00");
  });

  it("ein Storno braucht ebenfalls die Freigabe; bis dahin gilt das Original", async () => {
    const entwurf = (await json(await abruf())).draft;
    await freigeben(entwurf.id, pruefer1);
    const bewegungId = (await json(await freigeben(entwurf.id, pruefer2))).draft.resultId as string;
    const storno = await post(`/fund-movements/${bewegungId}/reverse`, { reason: "Falscher Betrag", valueDate: "2025-01-05" }, erfasser);
    expect(storno.status).toBe(201);
    // Unter `/fund-movements` antwortet die Testschicht mit internen Namen (siehe fonds-fixtures.ts).
    const stornoEntwurf = (await json(storno)).entwurf;
    expect(stornoEntwurf).toMatchObject({ art: "fondsbewegung_storno", status: "entwurf", bezugId: bewegungId, betrag: "-200000.00", valuta: "2025-01-05" });
    expect(await abgerufen()).toBe("200000.00");
    expect(await fehler(await post(`/fund-movements/${bewegungId}/reverse`, { reason: "Nochmal" }, zweiter))).toBe("reversal_draft_exists");
    await freigeben(stornoEntwurf.id, pruefer1);
    expect((await freigeben(stornoEntwurf.id, pruefer2)).status).toBe(201);
    expect(await abgerufen()).toBe("0.00");
  });

  it("mit einer geforderten Freigabe bucht die erste Freigabe einer anderen Person", async () => {
    expect((await patch(`/funds/${F}`, { capitalApprovalsRequired: 1 })).status).toBe(200);
    expect((await json(await get(`/funds/${F}`))).kapitalfreigaben).toBe(1);
    const entwurf = (await json(await abruf())).draft;
    expect(entwurf.approvalsRequired).toBe(1);
    expect(await fehler(await freigeben(entwurf.id, erfasser))).toBe("four_eyes_violated");
    expect(await json(await freigeben(entwurf.id, pruefer1))).toMatchObject({ posted: true, draft: { status: "approved" } });
    expect(await abgerufen()).toBe("200000.00");
  });

  it("bisherige Buchungen gelten als freigegeben; neue Fonds verlangen zwei Freigaben", async () => {
    await db.insert(s.fondsBewegung).values({ fondsId: F, art: "abruf", valuta: "2024-06-01", faelligAm: "2024-06-01", betrag: "100000.00" });
    expect(await abgerufen()).toBe("100000.00");
    const [f] = await db.select({ anzahl: s.fonds.kapitalfreigaben }).from(s.fonds);
    expect(f!.anzahl).toBe(2);
    const liste = await json(await get(`/funds/${F}/movements`));
    expect(liste.daten[0]).toMatchObject({ betrag: "100000.00", status: "freigegeben", stornoWartet: false });
  });

  it("verworfene Entwürfe bleiben im Verlauf und lassen sich nicht mehr freigeben", async () => {
    const entwurf = (await json(await abruf())).draft;
    const verworfen = await post(`/funds/${F}/capital-drafts/${entwurf.id}/discard`, { reason: "Doppelt erfasst" }, zweiter);
    expect(verworfen.status).toBe(200);
    expect((await json(verworfen)).draft).toMatchObject({ status: "discarded", discardReason: "Doppelt erfasst" });
    expect(await fehler(await freigeben(entwurf.id, pruefer1))).toBe("capital_draft_status_invalid");
    expect((await post(`/funds/${F}/capital-drafts/${entwurf.id}/discard`, {}, betrachter)).status).toBe(403);
  });

  it("Zahlungseingang und Kostenbuchung entstehen als Entwurf und zählen erst nach der Freigabe", async () => {
    const abrufEntwurf = (await json(await abruf())).draft;
    await freigeben(abrufEntwurf.id, pruefer1);
    const bewegungId = (await json(await freigeben(abrufEntwurf.id, pruefer2))).draft.resultId as string;
    const zahlung = await post(`/fund-movements/${bewegungId}/payments`, { organizationId: ID.orgA, amount: "100000", valueDate: "2025-02-01" }, erfasser);
    expect(zahlung.status).toBe(201);
    const zEntwurf = (await json(zahlung)).entwurf;
    expect(zEntwurf).toMatchObject({ art: "lp_zahlung", bezugId: bewegungId });
    const eingezahlt = async () => (await ladeKapitalstand(db, F, "2025-12-31")).fonds.eingezahlt;
    expect(await eingezahlt()).toBe("0.00");
    await freigeben(zEntwurf.id, pruefer1);
    await freigeben(zEntwurf.id, pruefer2);
    expect(await eingezahlt()).toBe("100000.00");

    const kosten = await post(`/funds/${F}/fees-and-expenses`, { type: "fund_expense", valueDate: "2025-03-01", amount: "1000" }, erfasser);
    expect(kosten.status).toBe(201);
    const kEntwurf = (await json(kosten)).entwurf;
    expect(kEntwurf).toMatchObject({ art: "fonds_kosten", betrag: "1000.00" });
    expect(await anzahl("fonds_kosten")).toBe(0);
    await freigeben(kEntwurf.id, pruefer1);
    await freigeben(kEntwurf.id, pruefer2);
    expect(await anzahl("fonds_kosten")).toBe(1);
  });

  it("Zahlungseingänge stehen im Änderungsprotokoll ihres Fonds, sichtbar nur mit Rolle und Bereich Finanzen", async () => {
    const abrufEntwurf = (await json(await abruf())).draft;
    await freigeben(abrufEntwurf.id, pruefer1);
    const bewegungId = (await json(await freigeben(abrufEntwurf.id, pruefer2))).draft.resultId as string;
    const zEntwurf = (await json(await post(`/fund-movements/${bewegungId}/payments`, { organizationId: ID.orgA, amount: "100000", valueDate: "2025-02-01" }, erfasser))).entwurf;
    await freigeben(zEntwurf.id, pruefer1);
    await freigeben(zEntwurf.id, pruefer2);
    const zeilen = await db.execute<{ fonds_id: string | null }>(sql`SELECT fonds_id FROM aenderung WHERE tabelle = 'lp_zahlung'`);
    expect(zeilen.rows).toEqual([{ fonds_id: F }]);

    await db.insert(s.fonds).values({ ...BANKVERBINDUNG, id: ID.anderer, name: "Zweiter Fonds", kurzname: "ZF", vintage: 2024, zeichnungskapital: "1000000" });
    const fremd = person("kb-fremd", { rollen: { [ID.anderer]: "betrachter" } });
    await legePersonAn(db, fremd);
    const lies = async (als: typeof fremd) => (await json(await get(`/changes?table=lp_zahlung`, als))).data as { fundId: string }[];
    expect((await lies(betrachter)).map((z) => z.fundId)).toEqual([F]);
    expect(await lies(fremd)).toEqual([]);

    // Gruppe mit Zugriff auf den Fonds, aber ohne den Bereich Finanzen: keine Änderungsabfrage
    const ohneFinanzen = person("kb-ohne-finanzen");
    const personId = await legePersonAn(db, ohneFinanzen);
    const [rolle] = await db.insert(s.rechterolle).values({ name: "Ohne Finanzen", bereiche: BEREICHE.filter((b) => b !== "finanzen") }).returning();
    const [gruppe] = await db.insert(s.nutzergruppe).values({ name: "Fonds A", stufe: "betrachter", fondsBeschraenkt: true }).returning();
    await db.insert(s.nutzergruppeRolle).values({ gruppeId: gruppe!.id, rolleId: rolle!.id });
    await db.insert(s.nutzergruppeFonds).values({ gruppeId: gruppe!.id, fondsId: F });
    await db.insert(s.nutzergruppeMitglied).values({ gruppeId: gruppe!.id, benutzerId: personId });
    expect((await get(`/changes?table=lp_zahlung`, ohneFinanzen)).status).toBe(403);
  });

  it("prüft die Periodensperre beim Anlegen und erneut bei der Freigabe", async () => {
    const entwurf = (await json(await abruf({ valueDate: "2025-03-01", dueDate: "2025-03-01" }))).draft;
    await db.insert(s.periodensperre).values({ fondsId: F, gesperrtBis: "2025-03-31", gesetztVon: "system" });
    await freigeben(entwurf.id, pruefer1);
    const gesperrt = await freigeben(entwurf.id, pruefer2);
    expect(gesperrt.status).toBe(409);
    expect(await fehler(gesperrt)).toBe("period_locked");
    expect((await entwuerfe())[0]).toMatchObject({ id: entwurf.id, status: "draft" });
    expect(await fehler(await abruf({ valueDate: "2025-03-15", dueDate: "2025-03-15" }))).toBe("period_locked");
  });

  it("die Urheber des Entwurfs geben auch die Mitteilungen nicht frei", async () => {
    const entwurf = (await json(await abruf())).draft;
    await freigeben(entwurf.id, pruefer1);
    const bewegungId = (await json(await freigeben(entwurf.id, pruefer2))).draft.resultId as string;
    const selbst = await post(`/funds/${F}/movements/${bewegungId}/notices/approve`, { language: "de" }, erfasser);
    expect(await fehler(selbst)).toBe("four_eyes_violated");
    expect((await post(`/funds/${F}/movements/${bewegungId}/notices/approve`, { language: "de" }, pruefer1)).status).toBe(201);
  });
});
