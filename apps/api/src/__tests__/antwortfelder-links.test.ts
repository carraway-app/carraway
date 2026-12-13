import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { erstelleTestApp, legePersonAn, person, STANDARD } from "./hilfen-auth";
import { leeren, oeffneTestdb, vehikelVon } from "./hilfen";
import { aufrufe, grundbestand, ID, json } from "./hilfen-instrumente";

/**
 * Antwortfelder für direkte Links in die Unternehmensakte (#733): Die Art der Organisation steht in den Antworten, deren Oberfläche auf eine Organisation verweist.
 * Gelesen wird über den öffentlichen Vertrag (englische Namen). Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const { post } = aufrufe(t);
const lies = async (pfad: string, als = STANDARD) => {
  const antwort = await t.requestEnglisch(pfad, { als });
  expect(antwort.status, pfad).toBe(200);
  return json(antwort);
};

const INVESTOR = "00000000-0000-4000-8000-0000000000e1";
const BERATER = "00000000-0000-4000-8000-0000000000e2";
const RUNDE = "00000000-0000-4000-8000-0000000000e3";
const FONDS2_BETEILIGUNG = "00000000-0000-4000-8000-0000000000e4";
const nurFonds1 = person("betrachter-links-f1", { rollen: { [ID.fonds]: "betrachter" } });

beforeEach(async () => {
  await grundbestand(db);
  await db.insert(s.organisation).values([
    { id: INVESTOR, name: "Investor Beispiel", art: "investor" },
    { id: BERATER, name: "Beratung Beispiel", art: "berater" },
  ]);
  await legePersonAn(db, nurFonds1);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Kontakte: Art der Organisation in verschachtelten Organisationen", () => {
  it("Termine nennen die Art der Organisation (organization.kind)", async () => {
    const [a, b] = await db
      .insert(s.aktivitaet)
      .values([
        { art: "termin", datum: "2099-01-01", titel: "Gespräch Alpha", organisationId: ID.orgA },
        { art: "termin", datum: "2099-01-02", titel: "Gespräch Investor", organisationId: INVESTOR },
      ])
      .returning();
    const benutzerId = await legePersonAn(db, STANDARD);
    await db.insert(s.aktivitaetSync).values([
      { aktivitaetId: a!.id, benutzerId, anbieter: "google", externHash: "h-links-1", beginn: new Date("2099-01-01T10:00:00Z") },
      { aktivitaetId: b!.id, benutzerId, anbieter: "google", externHash: "h-links-2", beginn: new Date("2099-01-02T10:00:00Z") },
    ]);
    const { data } = await lies("/meetings");
    expect(data.map((m: { title: string; organization: unknown }) => [m.title, m.organization])).toEqual([
      ["Gespräch Alpha", { id: ID.orgA, name: "Alpha Beispiel", kind: "company" }],
      ["Gespräch Investor", { id: INVESTOR, name: "Investor Beispiel", kind: "investor" }],
    ]);
  });

  it("Wiedervorlagen nennen die Art der Organisation, auch bei Beratern (advisor)", async () => {
    await db.insert(s.aktivitaet).values([
      { art: "notiz", datum: "2026-01-01", titel: "Nachfassen Alpha", organisationId: ID.orgA, wiedervorlage: "2026-02-01" },
      { art: "notiz", datum: "2026-01-01", titel: "Nachfassen Beratung", organisationId: BERATER, wiedervorlage: "2026-03-01" },
    ]);
    const { data } = await lies("/follow-ups?to=2026-12-31");
    expect(data.map((w: { title: string; organization: { kind: string } }) => [w.title, w.organization.kind])).toEqual([
      ["Nachfassen Alpha", "company"],
      ["Nachfassen Beratung", "advisor"],
    ]);
  });

  it("Aufgaben und Beschäftigungen nennen die Art der Organisation", async () => {
    await db.insert(s.aufgabe).values({ titel: "Unterlagen anfordern", organisationId: INVESTOR, erstelltVon: "test" });
    const aufgaben = await lies("/crm/tasks");
    expect(aufgaben.data[0].organization).toMatchObject({ id: INVESTOR, kind: "investor" });

    const [p] = await db.insert(s.person).values({ vorname: "Erika", nachname: "Beispiel" }).returning();
    await db.insert(s.beschaeftigung).values({ personId: p!.id, organisationId: ID.orgA, haupt: true });
    const beschaeftigungen = await lies(`/crm/employments?personId=${p!.id}`);
    expect(beschaeftigungen.data[0].organization).toMatchObject({ id: ID.orgA, kind: "company" });
  });

  it("Beziehungen nennen die Art der Gegenseite in beide Richtungen", async () => {
    await db.insert(s.organisationsbeziehung).values({ vonOrganisationId: ID.orgA, zuOrganisationId: INVESTOR, art: "investor" });
    const aus = await lies(`/organizations/${ID.orgA}`);
    expect(aus.relationships).toEqual([expect.objectContaining({ organization: expect.objectContaining({ id: INVESTOR, kind: "investor" }) })]);
    const ein = await lies(`/organizations/${INVESTOR}`);
    expect(ein.relationships).toEqual([expect.objectContaining({ organization: expect.objectContaining({ id: ID.orgA, kind: "company" }) })]);
  });

  it("zusammengeführte Organisation nennt die Art der Zielorganisation (mergedIntoKind), die Kennung bleibt eine Zeichenkette", async () => {
    await db.update(s.organisation).set({ zusammengefuehrtIn: INVESTOR }).where(eq(s.organisation.id, BERATER));
    await db.update(s.organisation).set({ zusammengefuehrtIn: ID.orgA }).where(eq(s.organisation.id, ID.orgB));
    const zuInvestor = await lies(`/organizations/${BERATER}`);
    expect(zuInvestor).toMatchObject({ mergedInto: INVESTOR, mergedIntoKind: "investor" });
    const zuUnternehmen = await lies(`/organizations/${ID.orgB}`);
    expect(zuUnternehmen).toMatchObject({ mergedInto: ID.orgA, mergedIntoKind: "company" });
    expect(await lies(`/organizations/${ID.orgA}`)).toMatchObject({ mergedInto: null, mergedIntoKind: null });
  });
});

describe("Portfolio: Art der Organisation bei Halter und Investor", () => {
  beforeEach(async () => {
    await db.insert(s.finanzierungsrunde).values({ id: RUNDE, organisationId: ID.orgA, bezeichnung: "Seed-Runde", datum: "2025-02-05", preMoney: "2000000.00", postMoney: "2750000.00", preisJeAnteil: "2.0000", anteileGesamtNach: "1375000" });
    await db.insert(s.rundenposition).values([
      { rundeId: RUNDE, vehikelId: await vehikelVon(db, INVESTOR), betrag: "500000.00", anteile: "250000", rolle: "co" },
      { rundeId: RUNDE, vehikelId: await vehikelVon(db, BERATER), betrag: "250000.00", anteile: "125000", rolle: "co" },
      { rundeId: RUNDE, fondsId: ID.fonds, betrag: "250000.00", anteile: "125000", rolle: "lead" },
    ]);
  });

  it("Kapitaltabelle: Halter und Inhaber nennen bei Organisationen die Art (organizationKind), bei Fonds nichts", async () => {
    const tabelle = await lies(`/investments/${ID.eigen}/cap-table?asOf=2026-01-01`);
    const arten = (liste: { holder: { type: string; id: string; organizationKind?: string } }[]) =>
      Object.fromEntries(liste.filter((z) => z.holder.type === "organization").map((z) => [z.holder.id, z.holder.organizationKind]));
    expect(arten(tabelle.rows)).toEqual({ [INVESTOR]: "investor", [BERATER]: "advisor" });
    expect(arten(tabelle.shareholder)).toEqual({ [INVESTOR]: "investor", [BERATER]: "advisor" });
    const fonds = tabelle.rows.find((z: { holder: { type: string } }) => z.holder.type === "fund");
    expect(fonds.holder).not.toHaveProperty("organizationKind");
  });

  it("Kapitaltabelle: Zeilen aus Anteilsübertragungen nennen die Art des Käufers", async () => {
    const [position] = await db.select().from(s.rundenposition).where(eq(s.rundenposition.vehikelId, await vehikelVon(db, INVESTOR)));
    await db.insert(s.anteilsuebertragung).values({
      organisationId: ID.orgA,
      quellePositionId: position!.id,
      kaeuferVehikelId: await vehikelVon(db, ID.orgC),
      datum: "2025-06-01",
      anzahl: "1000",
      preisJeAnteil: "2.000000",
      kaufpreis: "2000.00",
    });
    const tabelle = await lies(`/investments/${ID.eigen}/cap-table?asOf=2026-01-01`);
    const kaeufer = tabelle.rows.find((z: { holder: { id: string; type: string } }) => z.holder.type === "organization" && z.holder.id === ID.orgC);
    expect(kaeufer.holder.organizationKind).toBe("company");
  });

  it("Finanzierungsrunden: Investor nennt bei Organisationen die Art (organizationKind)", async () => {
    const { data } = await lies(`/organizations/${ID.orgA}/financing-rounds`);
    const positionen = data[0].positions as { investor: { type: string; id: string; organizationKind?: string } }[];
    expect(positionen.filter((p) => p.investor.type === "organization").map((p) => [p.investor.id, p.investor.organizationKind] as const).sort(([x], [y]) => x.localeCompare(y))).toEqual([[INVESTOR, "investor"], [BERATER, "advisor"]]);
    expect(positionen.find((p) => p.investor.type === "fund")!.investor).not.toHaveProperty("organizationKind");
  });
});

describe("Wandlung: Ziel-Beteiligung bei Altdaten", () => {
  const koerper = { cutoff: "2026-07-01", zinsenWandeln: true, preisregel: { rundenpreisJeAnteil: "12.5", discount: "0.2" }, nennwertJeAnteil: "1", runde: { neu: { bezeichnung: "Serie A", preMoney: "8000000", postMoney: "10000000", preisJeAnteil: "12.5", anteileGesamtNach: "800000" } } };

  beforeEach(async () => {
    const b = ID.wandel;
    await post(`/investments/${b}/transactions`, { type: "commitment", valueDate: "2026-01-01", amount: "200000" });
    await post(`/investments/${b}/transactions`, { type: "disbursement", valueDate: "2026-01-01", amount: "100000" });
    await post(`/beteiligungen/${b}/konditionen`, { gueltigAb: "2026-01-01", satzFix: "0.06", methode: "30E/360", zinsperiode: "jaehrlich", anker: "2027-01-01" });
    const antwort = await post(`/beteiligungen/${b}/wandlung`, koerper, "bearbeiter");
    expect(antwort.status).toBe(201);
  });

  it("nennt Organisation und Fonds der Ziel-Beteiligung; bei Altdaten mit anderem Fonds nur, wenn die Person ihn sehen darf", async () => {
    const pfad = `/investments/${ID.wandel}/instrument-data`;
    // Neue Wandlungen bleiben in derselben Beteiligung.
    expect((await lies(pfad)).conversion).toMatchObject({ targetInvestmentId: ID.wandel, targetInvestment: { organizationId: ID.orgC, fundId: ID.fonds } });

    // Altdaten: die Wandlung zeigt auf eine Beteiligung in einem anderen Fonds.
    await db.insert(s.beteiligung).values({ id: FONDS2_BETEILIGUNG, fondsId: ID.anderer, organisationId: ID.orgA, instrument: "offene_beteiligung", erstinvestment: "2025-01-01" });
    await db.update(s.wandlung).set({ zielBeteiligungId: FONDS2_BETEILIGUNG });
    expect((await lies(pfad)).conversion).toMatchObject({ targetInvestmentId: FONDS2_BETEILIGUNG, targetInvestment: { organizationId: ID.orgA, fundId: ID.anderer } });

    const eingeschraenkt = (await lies(pfad, nurFonds1)).conversion;
    expect(eingeschraenkt).toMatchObject({ targetInvestmentId: FONDS2_BETEILIGUNG, targetInvestment: null });
    expect(JSON.stringify(eingeschraenkt.targetInvestment)).not.toContain(ID.anderer);
  });
});
