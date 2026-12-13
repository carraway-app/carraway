import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { internerAufruf, MCP_DATENSATZ_STAND } from "../anmeldung/erweiterungs-zugang";
import type { InterneOperation } from "../erweiterung";
import { erstelleTestApp } from "./hilfen-auth";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { grundbestand, ID } from "./hilfen-instrumente";

/**
 * Zustandsprüfung für MCP-Änderungen im Schreibweg selbst (#573): Probelauf der Vorschau (Stand unter Zeilensperre, nichts geschrieben)
 * und Vergleich bei der Ausführung, unabhängig von der Prüfung vorab in der Erweiterung.
 */
const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);

const FELD = { fonds: "00000000-0000-4000-8000-000000070101", beteiligung: "00000000-0000-4000-8000-000000070102", organisation: "00000000-0000-4000-8000-000000070103", liste: "00000000-0000-4000-8000-000000070104" };
const LISTE = "00000000-0000-4000-8000-000000070105";
const felderVon = async (tabelle: string, id: string) => (await db.execute<{ f: unknown }>(sql`SELECT felder AS f FROM ${sql.identifier(tabelle)} WHERE id = ${id}`)).rows[0]!.f;

beforeEach(async () => {
  await grundbestand(db);
  // Eigene Felder und ein Listeneintrag für die Schreibwege mit frei benannten Schlüsseln (#701).
  await db.insert(s.liste).values({ id: LISTE, name: "Beispielliste", objekt: "organisation" });
  await db.insert(s.feldDefinition).values([
    { id: FELD.fonds, objekt: "fonds", typ: "text", name: "Notiz", schluessel: "notiz" },
    { id: FELD.beteiligung, objekt: "beteiligung", typ: "text", name: "Notiz", schluessel: "notiz" },
    { id: FELD.organisation, objekt: "organisation", typ: "text", name: "Notiz", schluessel: "notiz" },
    { id: FELD.liste, objekt: "organisation", listeId: LISTE, typ: "text", name: "Status", schluessel: "status" },
  ]);
  await db.insert(s.listeEintrag).values({ listeId: LISTE, datensatzId: ID.orgA });
  // Anmeldung außerhalb des internen Aufrufs; dessen Rechteprüfung lässt nur die geprüfte Route zu.
  expect((await t.requestApi("/funds")).status).toBe(200);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

const FREIGABE = "00000000-0000-4000-8000-00000000f573";
const anzahlAenderungen = async () => Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM aenderung`)).rows[0]!.n);
const instrumentVon = async (beteiligungId: string) => (await db.select({ id: s.instrument.id }).from(s.instrument).where(eq(s.instrument.beteiligungId, beteiligungId)))[0]!.id;

type Fall = { methode: "PUT" | "PATCH"; muster: string; pfad: () => Promise<string>; body: object; geschrieben: () => Promise<unknown> };
const faelle: [string, Fall][] = [
  ["Jahresergebnis", {
    methode: "PUT", muster: "/investments/:id/net-income/:year", pfad: async () => `/investments/${ID.eigen}/net-income/2024`, body: { amount: "1000.00" },
    geschrieben: async () => (await db.select().from(s.jahresueberschuss).where(eq(s.jahresueberschuss.beteiligungId, ID.eigen))).map((z) => z.betrag),
  }],
  ["Reserve", {
    methode: "PUT", muster: "/investments/:id/reserve", pfad: async () => `/investments/${ID.eigen}/reserve`, body: { amount: "250000", validFrom: "2025-03-01" },
    geschrieben: async () => (await db.select().from(s.reserve).where(eq(s.reserve.beteiligungId, ID.eigen))).map((z) => z.betrag),
  }],
  ["Meldedaten", {
    methode: "PUT", muster: "/organizations/:id/reporting-data", pfad: async () => `/organizations/${ID.orgA}/reporting-data`, body: { countryOfDomicile: "DE", region: null },
    geschrieben: async () => (await db.select().from(s.organisationMeldedaten).where(eq(s.organisationMeldedaten.organisationId, ID.orgA))).map((z) => z.sitzland),
  }],
  ["Instrument", {
    methode: "PATCH", muster: "/instruments/:id", pfad: async () => `/instruments/${await instrumentVon(ID.eigen)}`, body: { label: "Über MCP" },
    geschrieben: async () => (await db.select().from(s.instrument).where(eq(s.instrument.id, await instrumentVon(ID.eigen)))).map((z) => z.bezeichnung),
  }],
  ["Zusatzfelder eines Fonds (#701)", {
    methode: "PUT", muster: "/funds/:id/fields", pfad: async () => `/funds/${ID.fonds}/fields`, body: { values: { [FELD.fonds]: "Über MCP" } },
    geschrieben: () => felderVon("fonds", ID.fonds),
  }],
  ["Zusatzfelder einer Beteiligung (#701)", {
    methode: "PUT", muster: "/investments/:id/fields", pfad: async () => `/investments/${ID.eigen}/fields`, body: { values: { [FELD.beteiligung]: "Über MCP" } },
    geschrieben: () => felderVon("beteiligung", ID.eigen),
  }],
  ["CRM-Datensatz: System- und eigene Felder (#701)", {
    methode: "PATCH", muster: "/crm/records/:object/:id", pfad: async () => `/crm/records/organization/${ID.orgA}`, body: { system: { sector: "Robotik" }, customFields: { [FELD.organisation]: "Über MCP" } },
    geschrieben: async () => (await db.select({ sektor: s.organisation.sektor, felder: s.organisation.felder }).from(s.organisation).where(eq(s.organisation.id, ID.orgA)))[0],
  }],
  ["Listeneintrag (#701)", {
    methode: "PATCH", muster: "/crm/lists/:id/entries/:recordId", pfad: async () => `/crm/lists/${LISTE}/entries/${ID.orgA}`, body: { fields: { [FELD.liste]: "Über MCP" } },
    geschrieben: async () => (await db.select({ felder: s.listeEintrag.felder }).from(s.listeEintrag).where(eq(s.listeEintrag.listeId, LISTE)))[0]?.felder,
  }],
];

const intern = async (fall: Fall, operation: Partial<InterneOperation>) => {
  const pfad = await fall.pfad();
  return internerAufruf.run({ muster: fall.muster, lesend: false, ...operation }, () =>
    t.requestApi(pfad, { method: fall.methode, headers: { "content-type": "application/json" }, body: JSON.stringify(fall.body) }));
};

describe.each(faelle)("%s", (_name, fall) => {
  it("Probelauf: liefert den Stand unter Sperre und schreibt nichts", async () => {
    const vorher = await fall.geschrieben();
    const zeilen = await anzahlAenderungen();
    const antwort = await intern(fall, { mcpStandErmitteln: true });
    expect(antwort.status, await antwort.clone().text()).toBe(200);
    expect(antwort.headers.get(MCP_DATENSATZ_STAND)).toMatch(/^[0-9a-f]{64}$/);
    expect(await json(antwort)).toHaveProperty("state");
    expect(await fall.geschrieben()).toEqual(vorher);
    expect(await anzahlAenderungen()).toBe(zeilen);
  });

  it("Ausführung: schreibt nur mit dem Stand aus dem Probelauf", async () => {
    const vorher = await fall.geschrieben();
    const stand = (await intern(fall, { mcpStandErmitteln: true })).headers.get(MCP_DATENSATZ_STAND)!;
    for (const falsch of [{ mcpErwarteterStand: "0".repeat(64) }, {}]) {
      const antwort = await intern(fall, { mcpFreigabe: FREIGABE, ...falsch });
      expect(antwort.status).toBe(409);
      expect((await json(antwort)).error.code).toBe("mcp_state_changed");
      expect(await fall.geschrieben()).toEqual(vorher);
    }
    const antwort = await intern(fall, { mcpFreigabe: FREIGABE, mcpErwarteterStand: stand });
    expect(antwort.status, await antwort.clone().text()).toBeLessThan(300);
    expect(await fall.geschrieben()).not.toEqual(vorher);
  });
});

it("Probelauf an einem Schreibweg ohne Zustandsprüfung rollt zurück und meldet mcp_state_unavailable", async () => {
  const zeilen = await anzahlAenderungen();
  const antwort = await internerAufruf.run({ muster: "/organizations/:id", lesend: false, mcpStandErmitteln: true }, () =>
    t.requestApi(`/organizations/${ID.orgA}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Nicht gespeichert" }) }));
  expect(antwort.status).toBe(409);
  expect((await json(antwort)).error.code).toBe("mcp_state_unavailable");
  expect((await db.select({ name: s.organisation.name }).from(s.organisation).where(eq(s.organisation.id, ID.orgA)))[0]!.name).toBe("Alpha Beispiel");
  expect(await anzahlAenderungen()).toBe(zeilen);
});

it("ohne internen Aufruf bleibt der Schreibweg unverändert", async () => {
  const antwort = await t.requestApi(`/investments/${ID.eigen}/net-income/2024`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: "10.00" }) });
  expect(antwort.status).toBe(200);
  expect(antwort.headers.get(MCP_DATENSATZ_STAND)).toBeNull();
});

it("frei benannte Schlüssel: Ein unbekanntes Feld scheitert schon im Probelauf an der Prüfung gegen die Definitionen (#701)", async () => {
  const zeilen = await anzahlAenderungen();
  const antwort = await internerAufruf.run({ muster: "/funds/:id/fields", lesend: false, mcpStandErmitteln: true }, () =>
    t.requestApi(`/funds/${ID.fonds}/fields`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ values: { "00000000-0000-4000-8000-0000000701ff": "x" } }) }));
  expect(antwort.status).toBe(400);
  expect((await json(antwort)).error.code).toBe("field_value_invalid");
  expect(antwort.headers.get(MCP_DATENSATZ_STAND)).toBeNull();
  expect(await anzahlAenderungen()).toBe(zeilen);
});

it("der Stand eines CRM-Datensatzes trägt die Namen der API: gesendete Systemfelder und alle eigenen Felder (#701)", async () => {
  await db.update(s.organisation).set({ felder: { [FELD.organisation]: "Vorher" } }).where(eq(s.organisation.id, ID.orgA));
  const antwort = await internerAufruf.run({ muster: "/crm/records/:object/:id", lesend: false, mcpStandErmitteln: true }, () =>
    t.requestApi(`/crm/records/organization/${ID.orgA}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ system: { sector: "Robotik", kind: "investor" } }) }));
  expect(antwort.status, await antwort.clone().text()).toBe(200);
  expect((await json(antwort)).state).toEqual({ system: { sector: "Software", kind: "company" }, customFields: { [FELD.organisation]: "Vorher" } });
});
