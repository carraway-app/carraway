import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { erstelleTestApp, legeInvestorAn, legePersonAn, person } from "./hilfen-auth";
import { json, leeren, oeffneTestdb } from "./hilfen";

/** Archivieren und Wiederherstellen einzelner Organisationen (Entscheidung 376): Rechte, Sperren, Protokoll, Listen. */
const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
afterAll(() => pool.end());

const FONDS = "00000000-0000-4000-8000-0000000000a1";
const ADMIN = person("arch-admin", { globalVerwalter: true });
const BEARBEITER = person("arch-bea", { rollen: { [FONDS]: "bearbeiter" } });
const BETRACHTER = person("arch-bet", { rollen: { [FONDS]: "betrachter" } });

const post = (pfad: string, als = BEARBEITER, body?: unknown) =>
  t.requestApi(pfad, { method: "POST", als, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
const get = (pfad: string, als = BEARBEITER) => t.requestApi(pfad, { als });
const protokoll = (id: string) => db.select().from(s.aenderung).where(and(eq(s.aenderung.tabelle, "organisation"), eq(s.aenderung.datensatzId, id)));

async function organisation(name: string) {
  const [o] = await db.insert(s.organisation).values({ name, art: "unternehmen" }).returning();
  return o!.id;
}

// Einmal leeren: Die Testanwendung behält die Sitzungen der Personen über die Tests hinweg.
beforeAll(async () => {
  await leeren(db);
  await db.insert(s.fonds).values({ id: FONDS, name: "Fonds A", kurzname: "FA", vintage: 2024, zeichnungskapital: "1000000.00" });
});

describe("Organisation archivieren", () => {
  it("archiviert ohne Verknüpfungen, protokolliert und blendet aus Liste und Suche aus", async () => {
    const id = await organisation("Muster Archiv GmbH");
    const vorher = await json(await get(`/organizations/${id}`));
    expect(vorher.archivedAt).toBeNull();
    expect(vorher.archiveBlockers).toEqual([]);
    expect(vorher.archivable).toBe(true);

    const antwort = await post(`/organizations/${id}/archive`);
    expect(antwort.status).toBe(200);
    expect((await json(antwort)).archivedAt).toEqual(expect.any(String));
    expect((await protokoll(id)).map((z) => z.aktion)).toEqual(["archivieren"]);

    // Ein zweiter Aufruf ändert nichts und schreibt keine weitere Zeile.
    expect((await post(`/organizations/${id}/archive`)).status).toBe(200);
    expect(await protokoll(id)).toHaveLength(1);

    const liste = await json(await get("/organizations?search=Archiv"));
    expect(liste.data ?? liste.daten).toEqual([]);
    const suche = await json(await get("/search?q=Archiv"));
    expect(JSON.stringify(suche)).not.toContain(id);
    const dubletten = await json(await get(`/organizations/duplicates?name=${encodeURIComponent("Muster Archiv GmbH")}`));
    expect(JSON.stringify(dubletten)).not.toContain(id);

    // Per Adresse bleibt die Organisation erreichbar, mit Datum der Archivierung (auch als Unternehmen).
    expect((await json(await get(`/organizations/${id}`))).archivedAt).toEqual(expect.any(String));
    expect((await json(await get(`/companies/${id}`))).archivedAt).toEqual(expect.any(String));
    // Die Abschnitte der Akte laden weiter (nur lesen).
    for (const pfad of [`/activities?organizationId=${id}`, `/crm/employments?organizationId=${id}`, `/crm/tasks?organizationId=${id}`, `/organizations/${id}/register`, `/documents?targetType=organization&targetId=${id}`]) {
      expect((await get(pfad)).status, pfad).toBe(200);
    }
  });

  it("verlangt Bearbeiter", async () => {
    const id = await organisation("Muster Nur Lesen AG");
    expect((await post(`/organizations/${id}/archive`, BETRACHTER)).status).toBe(403);
    expect(await protokoll(id)).toHaveLength(0);
  });

  it("lehnt mit Beteiligung, Deal oder Investor-Zugang ab und nennt die Verknüpfungen", async () => {
    const id = await organisation("Muster Verknuepft KG");
    await db.insert(s.beteiligung).values({ fondsId: FONDS, organisationId: id, instrument: "offene_beteiligung", erstinvestment: "2025-01-01" });
    await db.insert(s.deal).values({ organisationId: id, titel: "Runde", status: "abgesagt", fondsId: FONDS });
    await legeInvestorAn(db, person("arch-lp"), [id]);

    // Der Verwalter sieht alles und bekommt alle drei Verknüpfungen genannt.
    const antwort = await post(`/organizations/${id}/archive`, ADMIN);
    expect(antwort.status).toBe(409);
    const { error } = await json(antwort);
    expect(error.code).toBe("record_referenced");
    expect(error.links).toEqual(["investments", "deals", "investor_accesses"]);
    expect(error.message).toContain("investments, deals, investor portal accesses");
    expect(await json(await get(`/organizations/${id}`, ADMIN))).toMatchObject({ archivable: false, archiveBlockers: ["investments", "deals", "investor_accesses"] });

    // Zugänge zum Investorenportal sieht nur der Verwalter: für die Bearbeiterin nur allgemein.
    const bearbeiter = await json(await post(`/organizations/${id}/archive`));
    expect(bearbeiter.error.links).toEqual(["investments", "deals"]);
    expect(bearbeiter.error.message).toContain("investments, deals, other linked records");
    expect(bearbeiter.error.message).not.toContain("investor portal accesses because");
    expect((await db.select().from(s.organisation).where(eq(s.organisation.id, id)))[0]?.archiviertAm).toBeNull();
  });

  it("verrät einer Person nur mit Kontakten weder Fonds noch Deal noch Kategorie", async () => {
    const id = await organisation("Muster Verborgen GmbH");
    await db.insert(s.beteiligung).values({ fondsId: FONDS, organisationId: id, instrument: "offene_beteiligung", erstinvestment: "2025-01-01" });
    await db.insert(s.deal).values({ organisationId: id, titel: "Geheime Runde", fondsId: FONDS });
    const nurKontakte = person("arch-nur-kontakte", { rollen: { [FONDS]: "bearbeiter" } });
    const benutzerId = await legePersonAn(db, nurKontakte);
    const [rolle] = await db.insert(s.rechterolle).values({ name: "Archiv nur Kontakte", bereiche: ["kontakte"] }).returning();
    const [gruppe] = await db.insert(s.nutzergruppe).values({ name: "Archiv nur Kontakte", stufe: "bearbeiter", fondsBeschraenkt: true, bereicheJeFonds: true }).returning();
    await db.insert(s.nutzergruppeRolle).values({ gruppeId: gruppe!.id, rolleId: rolle!.id });
    await db.insert(s.nutzergruppeFonds).values({ gruppeId: gruppe!.id, fondsId: FONDS, bereiche: ["kontakte"] });
    await db.insert(s.nutzergruppeMitglied).values({ gruppeId: gruppe!.id, benutzerId });

    const detail = await get(`/organizations/${id}`, nurKontakte);
    expect(detail.status).toBe(200);
    const d = await json(detail);
    expect(d).toMatchObject({ archivable: false, archiveBlockers: [] });
    const antwort = await post(`/organizations/${id}/archive`, nurKontakte);
    expect(antwort.status).toBe(409);
    const text = await antwort.text();
    expect(JSON.parse(text).error.links).toEqual([]);
    for (const verraeterisch of ["Geheime Runde", "Fonds A", FONDS, "because it has"]) expect(text).not.toContain(verraeterisch);
    // Die Meldung nennt nur die allgemeine Regel, keine Kategorie dieser Organisation.
    expect(JSON.parse(text).error.message).toContain("because it is linked to other records");
  });

  it("lehnt schon mit einem abgesagten Deal ab", async () => {
    const id = await organisation("Muster Deal GmbH");
    await db.insert(s.deal).values({ organisationId: id, titel: "Alt", status: "abgesagt" });
    const { error } = await json(await post(`/organizations/${id}/archive`));
    expect(error.links).toEqual(["deals"]);
  });

  it("nimmt für archivierte Organisationen keine neuen Deals an", async () => {
    const id = await organisation("Muster Ruhend AG");
    await post(`/organizations/${id}/archive`);
    const antwort = await post("/deals", ADMIN, { title: "Neue Runde", organizationId: id });
    expect(antwort.status).toBe(409);
    expect((await json(antwort)).error.code).toBe("organization_archived");
  });
});

describe("Organisation wiederherstellen", () => {
  it("nur globale Verwalter, mit Protokoll", async () => {
    const id = await organisation("Muster Zurueck GmbH");
    await post(`/organizations/${id}/archive`);

    expect((await post(`/organizations/${id}/restore`, BEARBEITER)).status).toBe(403);
    const antwort = await post(`/organizations/${id}/restore`, ADMIN);
    expect(antwort.status).toBe(200);
    expect((await json(antwort)).archivedAt).toBeNull();
    expect((await protokoll(id)).map((z) => z.aktion).sort()).toEqual(["archivieren", "wiederherstellen"]);
    expect(JSON.stringify(await json(await get("/organizations?search=Zurueck")))).toContain(id);

    // Nicht archiviert: unverändert, ohne Protokoll.
    expect((await post(`/organizations/${id}/restore`, ADMIN)).status).toBe(200);
    expect(await protokoll(id)).toHaveLength(2);
  });

  it("archivierte Organisationen listet nur der Verwalter", async () => {
    const id = await organisation("Muster Liste AG");
    const aktiv = await organisation("Muster Aktiv AG");
    await post(`/organizations/${id}/archive`);
    expect((await get("/organizations?archived=1", BEARBEITER)).status).toBe(403);
    const liste = await json(await get("/organizations?archived=1", ADMIN));
    const zeilen = (liste.data ?? liste.daten) as { id: string; archivedAt: string | null }[];
    expect(zeilen.map((z) => z.id)).not.toContain(aktiv);
    expect(zeilen.map((z) => z.id)).toContain(id);
    expect(zeilen.every((z) => z.archivedAt !== null)).toBe(true);
  });
});
