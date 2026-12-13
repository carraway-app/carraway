import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { erstelleTestApp, person } from "./hilfen-auth";
import { json, leeren, oeffneTestdb } from "./hilfen";

/**
 * Schreibwege an archivierten Organisationen (#655, Entscheidung 376): Jeder Weg, der die Organisation oder ihre Daten ändert oder neu mit ihr
 * verknüpft, antwortet mit 409 `organization_archived` und ändert nichts. Lesen bleibt möglich; Wiederherstellen öffnet die Wege wieder.
 */
const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
afterAll(() => pool.end());

const ADMIN = person("archw-admin", { globalVerwalter: true });

const anfrage = (methode: string, pfad: string, body?: unknown) =>
  t.requestApi(pfad, { method: methode, als: ADMIN, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

async function erwarteOk(antwort: Response, status = [200, 201, 204]) {
  if (!status.includes(antwort.status)) throw new Error(`${antwort.status} ${await antwort.text()}`);
  return antwort.status === 204 ? null : json(antwort);
}

async function organisation(name: string, art: "unternehmen" | "investor" = "unternehmen") {
  const [o] = await db.insert(s.organisation).values({ name, art }).returning();
  return o!.id;
}

const ids = { feld: "", unternehmen: "", investor: "", aktiv: "", klasse: "", runde: "", position: "", vehikel: "", person: "", fonds: "" };

beforeAll(async () => {
  await leeren(db);
  ids.fonds = (await db.insert(s.fonds).values({ name: "Dachfonds Beispiel", kurzname: "DFB", vintage: 2024, zeichnungskapital: "1000000.00" }).returning())[0]!.id;
  ids.unternehmen = await organisation("Muster Ruhe GmbH");
  ids.investor = await organisation("Muster Mitinvestor AG", "investor");
  ids.aktiv = await organisation("Muster Aktiv GmbH");
  const [p] = await db.insert(s.person).values({ vorname: "Erika", nachname: "Muster" }).returning();
  ids.person = p!.id;
  ids.klasse = (await erwarteOk(await anfrage("POST", `/organizations/${ids.unternehmen}/share-classes`, { name: "Serie A" })))!.id;
  ids.vehikel = (await erwarteOk(await anfrage("POST", `/organizations/${ids.investor}/vehicles`, { name: "Mitinvestor I" })))!.id;
  const runde = await erwarteOk(
    await anfrage("POST", `/organizations/${ids.unternehmen}/financing-rounds`, {
      label: "Seed",
      date: "2025-01-15",
      preMoney: "1000000",
      pricePerShare: "1",
      positions: [{ vehicleId: ids.vehikel, amount: "100000", shares: "100000", role: "co" }],
    }),
  );
  ids.runde = runde!.id;
  ids.position = runde!.positions[0].id;
  ids.feld = (await db.insert(s.feldDefinition).values({ objekt: "runde", typ: "text", name: "Notiz", schluessel: "notiz" }).returning())[0]!.id;
  for (const id of [ids.unternehmen, ids.investor]) await erwarteOk(await anfrage("POST", `/organizations/${id}/archive`));
});

describe("archivierte Organisation: Schreibwege gesperrt", () => {
  const faelle: [string, () => [string, string, unknown?]][] = [
    ["Stammdaten ändern", () => ["PATCH", `/organizations/${ids.unternehmen}`, { name: "Neu" }]],
    ["Zielfondsbeteiligung am archivierten Unternehmen", () => ["POST", `/funds/${ids.fonds}/target-funds`, { name: "Ziel Beispiel", organizationId: ids.unternehmen }]],
    ["Meldedaten erfassen", () => ["PUT", `/organizations/${ids.unternehmen}/reporting-data`, { countryOfDomicile: "DE", region: null }]],
    ["Anteilsklasse anlegen", () => ["POST", `/organizations/${ids.unternehmen}/share-classes`, { name: "Serie B" }]],
    ["Anteilsklasse ändern", () => ["PATCH", `/organizations/${ids.unternehmen}/share-classes/${ids.klasse}`, { name: "Serie A1" }]],
    ["Registereintrag erfassen", () => ["POST", `/organizations/${ids.unternehmen}/register/entries`, { companyName: "Muster Ruhe GmbH", court: "Amtsgericht Beispielstadt", registerType: "HRB", number: "12345", knowledgeCutoff: "2025-01-01" }]],
    ["Registerereignis erfassen", () => ["POST", `/organizations/${ids.unternehmen}/register/events`, { date: "2025-01-01", type: "miscellaneous", text: "Eintrag" }]],
    ["Registerbeobachtung schalten", () => ["PUT", `/organizations/${ids.unternehmen}/register/monitoring`, { active: true }]],
    ["Mitarbeiterpool anlegen", () => ["POST", `/organizations/${ids.unternehmen}/employee-pools`, { type: "esop", label: "ESOP", size: "1000", date: "2025-01-01" }]],
    ["Finanzierungsrunde anlegen", () => ["POST", `/organizations/${ids.unternehmen}/financing-rounds`, { type: "bridge", label: "Brücke", date: "2025-02-01" }]],
    ["Finanzierungsrunde ändern", () => ["PATCH", `/financing-rounds/${ids.runde}`, { label: "Seed 2" }]],
    ["Finanzierungsrunde löschen", () => ["DELETE", `/financing-rounds/${ids.runde}`]],
    ["Rundenposition: Klasse setzen", () => ["PATCH", `/round-positions/${ids.position}`, { shareClassId: ids.klasse }]],
    ["Vehikel anlegen", () => ["POST", `/organizations/${ids.investor}/vehicles`, { name: "Mitinvestor II" }]],
    ["Vehikel ändern", () => ["PATCH", `/vehicles/${ids.vehikel}`, { name: "Mitinvestor I neu" }]],
    ["Vehikel löschen", () => ["DELETE", `/vehicles/${ids.vehikel}`]],
    ["Position mit archiviertem Investor", () => ["POST", `/organizations/${ids.aktiv}/financing-rounds`, { label: "Seed", date: "2025-01-15", preMoney: "1000000", pricePerShare: "1", positions: [{ organizationId: ids.investor, amount: "1000", shares: "1000", role: "co" }] }]],
    ["Kontaktrolle anlegen", () => ["POST", "/contact-roles", { personId: ids.person, organizationId: ids.unternehmen, role: "executive" }]],
    ["Beziehung anlegen (von)", () => ["POST", "/organization-relationships", { fromOrganizationId: ids.unternehmen, toOrganizationId: ids.aktiv, kind: "other" }]],
    ["Beziehung anlegen (zu)", () => ["POST", "/organization-relationships", { fromOrganizationId: ids.aktiv, toOrganizationId: ids.unternehmen, kind: "other" }]],
    ["Aktivität anlegen", () => ["POST", "/activities", { organizationId: ids.unternehmen, kind: "note", title: "Notiz", date: "2025-01-01" }]],
    ["Person anlegen", () => ["POST", "/people", { firstName: "Max", lastName: "Beispiel", organizationId: ids.unternehmen, duplicateConfirmed: true }]],
    ["Person zuordnen", () => ["PATCH", `/people/${ids.person}`, { organizationId: ids.unternehmen }]],
    ["Deal anlegen", () => ["POST", "/deals", { title: "Neue Runde", organizationId: ids.unternehmen }]],
    ["Beteiligung anlegen (409 statt 404, #706)", () => ["POST", `/funds/${ids.fonds}/investments`, { organizationId: ids.unternehmen, instrument: "loan", initialInvestment: "2025-01-01" }]],
    ["Zusatzfelder der Runde (#706)", () => ["PUT", `/financing-rounds/${ids.runde}/fields`, { values: { [ids.feld]: "Wert" } }]],
    ["Zusammenführen (Ziel archiviert)", () => ["POST", `/organizations/${ids.unternehmen}/merge`, { sourceId: ids.aktiv }]],
    ["Zusammenführen (Quelle archiviert)", () => ["POST", `/organizations/${ids.aktiv}/merge`, { sourceId: ids.unternehmen }]],
  ];

  it.each(faelle)("%s", async (_name, fall) => {
    const [methode, pfad, body] = fall();
    const vorher = await db.select({ n: s.aenderung.id }).from(s.aenderung);
    const antwort = await anfrage(methode, pfad, body);
    const text = await antwort.text();
    expect(antwort.status, text).toBe(409);
    expect(JSON.parse(text).error).toMatchObject({ code: "organization_archived", message: expect.stringContaining("archived") });
    expect(await db.select({ n: s.aenderung.id }).from(s.aenderung)).toHaveLength(vorher.length);
  });

  it("die Vorschau des Zusammenführens meldet die Sperre schon vorher", async () => {
    const antwort = await anfrage("POST", `/organizations/${ids.aktiv}/merge/preview`, { sourceId: ids.unternehmen });
    expect(antwort.status).toBe(409);
    expect((await json(antwort)).error.code).toBe("organization_archived");
  });

  it("Lesewege bleiben offen", async () => {
    for (const pfad of [`/organizations/${ids.unternehmen}`, `/organizations/${ids.unternehmen}/share-classes`, `/organizations/${ids.unternehmen}/financing-rounds`, `/financing-rounds/${ids.runde}`, `/organizations/${ids.investor}/vehicles`, `/organizations/${ids.unternehmen}/employee-pools`]) {
      expect((await anfrage("GET", pfad)).status, pfad).toBe(200);
    }
  });

  it("die Vorschaukarte eines Verweises zeigt archivierte Unternehmen gekennzeichnet statt 404", async () => {
    const antwort = await anfrage("GET", `/crm/records/organization/${ids.unternehmen}/card`);
    expect(antwort.status).toBe(200);
    expect(await json(antwort)).toMatchObject({ name: "Muster Ruhe GmbH", archived: true });
    expect(await json(await anfrage("GET", `/crm/records/organization/${ids.aktiv}/card`))).toMatchObject({ archived: false });
  });

  it("nach dem Wiederherstellen sind die Wege wieder offen", async () => {
    await erwarteOk(await anfrage("POST", `/organizations/${ids.unternehmen}/restore`));
    expect((await anfrage("PATCH", `/organizations/${ids.unternehmen}`, { sector: "Software" })).status).toBe(200);
    expect((await anfrage("PATCH", `/financing-rounds/${ids.runde}`, { label: "Seed 2" })).status).toBe(200);
    const [o] = await db.select().from(s.organisation).where(eq(s.organisation.id, ids.unternehmen));
    expect(o?.sektor).toBe("Software");
  });
});

describe("Archivieren gegen gleichzeitiges Anlegen eines Deals", () => {
  it("ein Deal, der nach dem Archivieren angelegt werden soll, wartet und bekommt 409", async () => {
    const id = await organisation("Muster Nachzuegler GmbH");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT 1 FROM organisation WHERE id = $1 FOR UPDATE", [id]);
      const anlegen = anfrage("POST", "/deals", { title: "Zu spät", organizationId: id });
      await new Promise((r) => setTimeout(r, 150));
      await client.query("UPDATE organisation SET archiviert_am = now() WHERE id = $1", [id]);
      await client.query("COMMIT");
      const antwort = await anlegen;
      expect(antwort.status).toBe(409);
      expect((await json(antwort)).error.code).toBe("organization_archived");
      expect(await db.select().from(s.deal).where(eq(s.deal.organisationId, id))).toHaveLength(0);
    } finally {
      client.release();
    }
  });
});
