import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { sql } from "drizzle-orm";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legeInvestorAn, legePersonAn, person, type Testperson } from "./hilfen-auth";

/**
 * Unternehmensakte (Entscheidung 529): Kopf mit den Positionen je Fonds und Rechte-Matrix. Die Akte verbindet Kontakte (ohne Fonds) und Portfolio je
 * Fonds; kein Recht wird erweitert. Neben dem Kopf prüft der Test die Routen, aus denen die Abschnitte laden, mit denselben Rollen. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const ADMIN = person("akte-admin", { globalVerwalter: true });
const OHNE = person("akte-ohne-rolle");
const F1 = "00000000-0000-4000-8000-0000000000a1";
const F2 = "00000000-0000-4000-8000-0000000000a2";
const BETRACHTER_F1 = person("akte-betrachter-f1", { rollen: { [F1]: "betrachter" } });
const portfolioEins = person("akte-portfolio-f1");
const portfolioEinsFinanzenZwei = person("akte-portfolio-f1-finanzen-f2");
const nurKontakte = person("akte-nur-kontakte");
const nurFinanzenZwei = person("akte-nur-finanzen-f2");
const INVESTOR = person("akte-investor");
const holen = async (pfad: string, als: Testperson = ADMIN) => t.request(pfad, { als });

const ids: Record<string, string> = {};

beforeAll(async () => {
  await leeren(db);
  await db.insert(s.fonds).values([
    { id: F1, name: "Aktenfonds Eins", kurzname: "AF1", vintage: 2024, zeichnungskapital: "10000000.00" },
    { id: F2, name: "Aktenfonds Zwei", kurzname: "AF2", vintage: 2024, zeichnungskapital: "10000000.00" },
  ]);
  const orgs = await db
    .insert(s.organisation)
    .values([
      { name: "Halbinsel Robotik GmbH", art: "unternehmen", sektor: "Robotik", ort: "Kiel" },
      { name: "Leerlauf Systeme GmbH", art: "unternehmen" },
      { name: "Westwind Beratung", art: "berater" },
      { name: "Ostsee Kapital AG", art: "investor" },
    ])
    .returning({ id: s.organisation.id, name: s.organisation.name });
  for (const o of orgs) ids[o.name] = o.id;
  const positionen = await db
    .insert(s.beteiligung)
    .values([
      { fondsId: F1, organisationId: ids["Halbinsel Robotik GmbH"]!, instrument: "offene_beteiligung", erstinvestment: "2024-03-01" },
      { fondsId: F2, organisationId: ids["Halbinsel Robotik GmbH"]!, instrument: "darlehen", erstinvestment: "2025-02-01" },
      { fondsId: F2, organisationId: ids["Westwind Beratung"]!, instrument: "darlehen", erstinvestment: "2025-01-01" },
    ])
    .returning({ id: s.beteiligung.id, fondsId: s.beteiligung.fondsId, organisationId: s.beteiligung.organisationId });
  ids.positionF1 = positionen.find((p) => p.fondsId === F1)!.id;
  ids.positionF2 = positionen.find((p) => p.fondsId === F2 && p.organisationId === ids["Halbinsel Robotik GmbH"])!.id;

  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // Rollen bündeln die Bereiche; die Bereiche je Fonds schränken nur Daten eines Fonds ein (Kontakte haben keinen Fonds und folgen der Rolle).
  const rolle = async (name: string, areas: string[]) => (await json(await anfrage("/permissions/roles", { name, areas }))).id as string;
  const portfolio = await rolle("Portfolio", ["portfolio"]);
  const portfolioFinanzen = await rolle("Portfolio und Finanzen", ["portfolio", "finance"]);
  const kontakte = await rolle("Kontakte", ["contacts"]);
  const finanzen = await rolle("Finanzen", ["finance"]);
  const gruppe = async (name: string, fundAreas: Record<string, string[]>, rolleId: string, mitglied: Testperson) => {
    const antwort = await anfrage("/permissions/groups", { name, level: "viewer", fundsRestricted: true, areasPerFund: true, fundIds: Object.keys(fundAreas), fundAreas, roleIds: [rolleId], memberIds: [await legePersonAn(db, mitglied)] });
    expect(antwort.status, name).toBe(201);
  };
  await gruppe("Portfolio am ersten Fonds", { [F1]: ["portfolio"] }, portfolio, portfolioEins);
  await gruppe("Portfolio und Finanzen getrennt", { [F1]: ["portfolio"], [F2]: ["finance"] }, portfolioFinanzen, portfolioEinsFinanzenZwei);
  await gruppe("Nur Kontakte", { [F1]: ["contacts"], [F2]: ["contacts"] }, kontakte, nurKontakte);
  await gruppe("Nur Finanzen am zweiten Fonds", { [F2]: ["finance"] }, finanzen, nurFinanzenZwei);
  await legePersonAn(db, BETRACHTER_F1);
  await legePersonAn(db, OHNE);
  await legeInvestorAn(db, INVESTOR, [ids["Ostsee Kapital AG"]!]);
});
afterAll(async () => {
  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  await leeren(db);
  await pool.end();
});

const kopf = (id: string, als: Testperson = ADMIN) => holen(`/companies/${id}`, als);

describe("Kopf der Unternehmensakte", () => {
  it("liefert die Organisation und die Positionen je Fonds in der Reihenfolge des Erstinvestments", async () => {
    const antwort = await kopf(ids["Halbinsel Robotik GmbH"]!);
    expect(antwort.status).toBe(200);
    const d = await json(antwort);
    expect(d).toMatchObject({ id: ids["Halbinsel Robotik GmbH"], name: "Halbinsel Robotik GmbH", kind: "company", sector: "Robotik", contacts: true });
    expect(d.investments.map((b: { id: string; fund: { id: string; name: string } }) => [b.id, b.fund.id, b.fund.name])).toEqual([
      [ids.positionF1, F1, "Aktenfonds Eins"],
      [ids.positionF2, F2, "Aktenfonds Zwei"],
    ]);
  });

  it("andere Arten sind keine Firma, außer mit einer sichtbaren Position; unbekannte Organisationen gibt es nicht", async () => {
    expect((await kopf(ids["Ostsee Kapital AG"]!)).status).toBe(404);
    expect((await kopf("00000000-0000-4000-8000-00000000dead")).status).toBe(404);
    // Die Beratung hält der zweite Fonds: Mit Portfolio dort ist sie eine Firma, für Kontakte allein bleibt sie eine Organisation.
    expect((await kopf(ids["Westwind Beratung"]!)).status).toBe(200);
    expect((await kopf(ids["Westwind Beratung"]!, nurKontakte)).status).toBe(404);
    expect((await kopf(ids["Westwind Beratung"]!, portfolioEins)).status).toBe(404);
  });
});

/**
 * Rechte-Matrix (Plan 6.5): je Rolle Zugang zur Akte, die Positionen (Fonds) und ob die Abschnitte der Kontakte erscheinen. Die Spalten rechts prüfen die
 * Routen der Abschnitte: Organisation (Kontakte), Beteiligung je Fonds (Portfolio), Finanzierungsrunden der Firma (Portfolio).
 */
describe("Rechte-Matrix der Unternehmensakte", () => {
  it.each<[string, Testperson, number, string[], boolean, { organisation: number; positionF1: number; positionF2: number }]>([
    ["Verwalter global", ADMIN, 200, [F1, F2], true, { organisation: 200, positionF1: 200, positionF2: 200 }],
    ["Betrachter am ersten Fonds (alle Bereiche dort)", BETRACHTER_F1, 200, [F1], true, { organisation: 200, positionF1: 200, positionF2: 403 }],
    ["nur Portfolio an Fonds 1", portfolioEins, 200, [F1], false, { organisation: 403, positionF1: 200, positionF2: 403 }],
    ["Portfolio an Fonds 1, Finanzen an Fonds 2", portfolioEinsFinanzenZwei, 200, [F1], false, { organisation: 403, positionF1: 200, positionF2: 403 }],
    ["nur Kontakte", nurKontakte, 200, [], true, { organisation: 200, positionF1: 403, positionF2: 403 }],
  ])("%s", async (_name, als, status, fonds, kontakte, abschnitte) => {
    const antwort = await kopf(ids["Halbinsel Robotik GmbH"]!, als);
    expect(antwort.status).toBe(status);
    const d = await json(antwort);
    expect(d.investments.map((b: { fund: { id: string } }) => b.fund.id)).toEqual(fonds);
    expect(d.contacts).toBe(kontakte);
    // Keine Position trägt einen Fonds, an dem die Person kein Portfolio hat.
    for (const b of d.investments as { fund: { id: string } }[]) expect(fonds).toContain(b.fund.id);
    expect((await holen(`/organizations/${ids["Halbinsel Robotik GmbH"]}`, als)).status).toBe(abschnitte.organisation);
    expect((await holen(`/investments/${ids.positionF1}`, als)).status).toBe(abschnitte.positionF1);
    expect((await holen(`/investments/${ids.positionF2}`, als)).status).toBe(abschnitte.positionF2);
  });

  it("ohne Kontakte und ohne Portfolio an einem haltenden Fonds bleibt die Akte verschlossen", async () => {
    expect((await kopf(ids["Halbinsel Robotik GmbH"]!, nurFinanzenZwei)).status).toBe(403);
    expect((await kopf(ids["Leerlauf Systeme GmbH"]!, portfolioEins)).status).toBe(403);
    expect((await kopf(ids["Halbinsel Robotik GmbH"]!, OHNE)).status).toBe(403);
  });

  it("eine Firma ohne Position öffnet nur mit Kontakte, ohne Positionen", async () => {
    const d = await json(await kopf(ids["Leerlauf Systeme GmbH"]!, nurKontakte));
    expect(d.investments).toEqual([]);
    expect(d.contacts).toBe(true);
  });

  it("Investor-Benutzer erreichen die Akte nie", async () => {
    const antwort = await kopf(ids["Halbinsel Robotik GmbH"]!, INVESTOR);
    expect(antwort.status).toBe(403);
    expect((await json(antwort)).error.code).toBe("portal_only");
  });
});

describe("Liste der Firmen im Portfolio", () => {
  const liste = async (als: Testperson, abfrage = "") => {
    const antwort = await holen(`/companies${abfrage}`, als);
    expect(antwort.status).toBe(200);
    return (await json(antwort)).data as { id: string; name: string; investments: { id: string; status: string; fund: { id: string } }[] }[];
  };

  it("zeigt Firmen mit ihren Positionen, nur an Fonds mit Portfolio", async () => {
    const alle = await liste(ADMIN);
    expect(alle.map((f) => f.name)).toEqual(["Halbinsel Robotik GmbH", "Westwind Beratung"]);
    expect(alle[0]!.investments.map((b) => b.fund.id)).toEqual([F1, F2]);
    const eins = await liste(portfolioEins);
    expect(eins.map((f) => f.name)).toEqual(["Halbinsel Robotik GmbH"]);
    expect(eins[0]!.investments.map((b) => b.fund.id)).toEqual([F1]);
    expect((await liste(portfolioEinsFinanzenZwei)).flatMap((f) => f.investments.map((b) => b.fund.id))).toEqual([F1]);
  });

  it("ohne Portfolio ist die Liste leer", async () => {
    expect(await liste(nurKontakte)).toEqual([]);
    expect(await liste(nurFinanzenZwei)).toEqual([]);
  });

  it("filtert nach Fonds und Status auf dem Server, ein fremder Fonds bleibt leer", async () => {
    expect((await liste(ADMIN, `?fundId=${F2}`)).map((f) => [f.name, f.investments.length])).toEqual([["Halbinsel Robotik GmbH", 1], ["Westwind Beratung", 1]]);
    expect(await liste(portfolioEins, `?fundId=${F2}`)).toEqual([]);
    expect(await liste(ADMIN, "?status=exited")).toEqual([]);
    expect((await liste(ADMIN, "?status=active")).length).toBe(2);
  });

  it("Investor-Benutzer und Personen ohne Rolle erreichen die Liste nicht", async () => {
    expect((await holen("/companies", INVESTOR)).status).toBe(403);
    expect((await holen("/companies", OHNE)).status).toBe(403);
  });
});
