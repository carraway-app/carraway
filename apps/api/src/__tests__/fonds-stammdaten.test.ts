import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fondsBewegung } from "@carraway/db";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, person } from "./hilfen-auth";
import { aufrufe, grundbestand, ID, protokollZeilen } from "./hilfen-instrumente";

const { db, pool } = oeffneTestdb();
let app: ReturnType<typeof erstelleTestApp>;
let anfragen: ReturnType<typeof aufrufe>;
const verwalter = person("fonds-stamm-verwalter", { rollen: { [ID.fonds]: "verwalter" } });
const betrachter = person("fonds-stamm-leser", { rollen: { [ID.fonds]: "betrachter" } });
const pfad = `/fonds/${ID.fonds}`;
const eingabe = { name: " Neuer Fonds ", kurzname: " NF ", vintage: 2026, zeichnungskapital: "50000000.50", waehrung: "usd" };

beforeEach(async () => {
  await grundbestand(db);
  app = erstelleTestApp(db);
  anfragen = aufrufe(app);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Fondsstammdaten", () => {
  it("legt einen Fonds als globaler Verwalter an, meldet doppelte Kurznamen und protokolliert die Anlage", async () => {
    const { get, post } = anfragen;
    expect((await post("/fonds", eingabe, verwalter)).status).toBe(403);
    expect((await post("/fonds", { ...eingabe, zeichnungskapital: "100.123" })).status).toBe(400);
    expect((await post("/fonds", { ...eingabe, waehrung: "US" })).status).toBe(400);

    const angelegt = await post("/fonds", eingabe);
    expect(angelegt.status).toBe(201);
    const neu = await json(angelegt);
    expect(neu).toEqual({ ...eingabe, id: expect.any(String), name: "Neuer Fonds", kurzname: "NF", waehrung: "USD" });
    expect(await json(await get(`/fonds/${neu.id}`))).toEqual({ ...neu, bewertungsfreigaben: 1, bewertungspruefung: null, kapitalfreigaben: 2, wiederabrufErlaubt: false, anschrift: null, bankKontoinhaber: null, bankName: null, bankIban: null, bankBic: null, runwayWarnungMonate: 12, runwayKritischMonate: 6, quartalsfristen: null });
    expect((await json(await get("/fonds"))).daten).toContainEqual({ ...neu, abgedeckt: "0.00", zusagenVollstaendig: true });
    expect((await json(await get("/fonds", verwalter))).daten).not.toContainEqual(expect.objectContaining({ id: neu.id }));

    const doppelt = await post("/fonds", eingabe);
    expect(doppelt.status).toBe(409);
    expect((await json(doppelt)).error.code).toBe("fund_short_name_taken");
    expect(await protokollZeilen(db, "fonds", "anlegen")).toHaveLength(1);
  });

  it("verwendet über HTTP nur die öffentlichen Namen und nennt ungültige englische Felder", async () => {
    const senden = (body: object) => app.requestApi("/funds", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const english = { name: "Example Fund", shortName: "EF", vintage: 2026, subscribedCapital: "100000.50", currency: "USD" };
    const einstellungen = {
      valuationApprovalsRequired: 2,
      valuationReview: { active: true, justificationMonths: 6, concentrationMonths: 3, concentrationPercent: 20 },
    };
    expect((await senden(eingabe)).status).toBe(400);
    expect((await senden({ ...english, ...einstellungen })).status).toBe(400);
    const invalid = await senden({ ...english, subscribedCapital: "100.123" });
    expect(invalid.status).toBe(400);
    expect((await json(invalid)).error.fields).toContainEqual(expect.objectContaining({ field: "subscribedCapital" }));
    const erstellt = await senden(english);
    expect(erstellt.status).toBe(201);
    const fonds = await json(erstellt);
    expect(fonds).toEqual({ ...english, id: expect.any(String) });
    const detailPfad = `/funds/${fonds.id}`;
    const detail = await app.requestApi(detailPfad);
    expect(detail.status).toBe(200);
    expect(await json(detail)).toEqual({ ...fonds, valuationApprovalsRequired: 1, valuationReview: null, capitalApprovalsRequired: 2, recallAllowed: false, address: null, bankAccountHolder: null, bankName: null, bankIban: null, bankBic: null, runwayWarningMonths: 12, runwayCriticalMonths: 6, quarterDeadlines: null });

    const geaendert = await app.requestApi(detailPfad, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(einstellungen),
    });
    expect(geaendert.status).toBe(200);
    const ohneBank = { capitalApprovalsRequired: 2, recallAllowed: false, address: null, bankAccountHolder: null, bankName: null, bankIban: null, bankBic: null, runwayWarningMonths: 12, runwayCriticalMonths: 6, quarterDeadlines: null };
    expect(await json(geaendert)).toEqual({ ...fonds, ...einstellungen, ...ohneBank });
    const gespeichert = await app.requestApi(detailPfad);
    expect(gespeichert.status).toBe(200);
    expect(await json(gespeichert)).toEqual({ ...fonds, ...einstellungen, ...ohneBank });

    const liste = await app.requestApi("/funds?changedSince=2020-01-01T00:00:00Z");
    expect(liste.status).toBe(200);
    expect((await json(liste)).data).toContainEqual({ ...fonds, covered: "0.00", commitmentsComplete: true });
    expect((await app.requestApi("/fonds")).ok).toBe(false);
  });

  it("erlaubt Ansicht ab betrachter und Änderungen nur Verwaltern des jeweiligen Fonds", async () => {
    const { get, patch } = anfragen;
    expect((await app.request(pfad, { als: null })).status).toBe(401);
    expect((await get(pfad, betrachter)).status).toBe(200);
    expect((await get(`/fonds/${ID.anderer}`, verwalter)).status).toBe(403);
    expect((await get(`/fonds/${randomUUID()}`)).status).toBe(404);
    expect((await patch(pfad, { name: "Umbenannt" }, betrachter)).status).toBe(403);
    expect((await patch(`/fonds/${ID.anderer}`, { name: "Umbenannt" }, verwalter)).status).toBe(403);
    expect((await patch(pfad, {}, verwalter)).status).toBe(400);
    expect((await patch(pfad, { waehrung: "USD" }, verwalter)).status).toBe(400);

    const doppelt = await patch(pfad, { kurzname: "TF2" }, verwalter);
    expect(doppelt.status).toBe(409);
    expect((await json(doppelt)).error.code).toBe("fund_short_name_taken");
    const antwort = await patch(pfad, { name: "Umbenannt", vintage: 2023 }, verwalter);
    expect(antwort.status).toBe(200);
    expect(await json(antwort)).toMatchObject({ id: ID.fonds, name: "Umbenannt", vintage: 2023, waehrung: "EUR" });
    expect(await protokollZeilen(db, "fonds", "aendern")).toHaveLength(1);
  });

  it("verhindert, dass das Zeichnungskapital unter das bereits abgerufene Kapital sinkt", async () => {
    const { get, patch } = anfragen;
    await db.insert(fondsBewegung).values({ fondsId: ID.fonds, art: "abruf", betrag: "100.00", valuta: "2026-01-01" });
    const antwort = await patch(pfad, { zeichnungskapital: "99.99" });
    expect(antwort.status).toBe(409);
    expect((await json(antwort)).error.code).toBe("subscribed_capital_below_calls");
    expect((await json(await get(pfad))).zeichnungskapital).toBe("10000000.00");
    expect((await patch(pfad, { zeichnungskapital: "100.00" })).status).toBe(200);
  });
});

describe("Runway-Schwellen und Quartalsfristen je Fonds (Rückmeldung aus dem Bewertungstest)", () => {
  it("Vorgabe 12 und 6 Monate ohne Fristen; Verwalter ändern Schwellen und Fristen, ungültige Werte werden abgelehnt", async () => {
    const { get, patch } = anfragen;
    expect(await json(await get(pfad))).toMatchObject({ runwayWarnungMonate: 12, runwayKritischMonate: 6, quartalsfristen: null });
    expect((await patch(pfad, { runwayWarnungMonate: 9 }, betrachter)).status).toBe(403);
    expect((await patch(pfad, { runwayWarnungMonate: 9 }, verwalter)).status).toBe(200);
    expect(await json(await get(pfad))).toMatchObject({ runwayWarnungMonate: 9, runwayKritischMonate: 6 });
    // Die kritische Schwelle liegt unter der Warnschwelle, auch wenn nur eine der beiden geändert wird.
    const zuHoch = await patch(pfad, { runwayKritischMonate: 9 }, verwalter);
    expect(zuHoch.status).toBe(400);
    expect((await json(zuHoch)).error.fields).toContainEqual(expect.objectContaining({ field: "runwayKritischMonate" }));
    expect((await patch(pfad, { runwayWarnungMonate: 61 }, verwalter)).status).toBe(400);
    expect((await patch(pfad, { runwayKritischMonate: 0 }, verwalter)).status).toBe(400);

    const fristen = { datenTage: 15, bewertungTage: 20, freigabeTage: 25, meldungTage: 25 };
    expect((await patch(pfad, { quartalsfristen: fristen }, verwalter)).status).toBe(200);
    expect((await json(await get(pfad))).quartalsfristen).toEqual(fristen);
    // Die Datenfrist ist die Vorgabe für Abfragepläne (höchstens 28 Tage nach Periodenende).
    expect((await patch(pfad, { quartalsfristen: { datenTage: 29 } }, verwalter)).status).toBe(400);
    expect((await patch(pfad, { quartalsfristen: { bewertungTage: 20 } }, verwalter)).status).toBe(200);
    expect((await json(await get(pfad))).quartalsfristen).toEqual({ bewertungTage: 20 });
    expect((await patch(pfad, { quartalsfristen: null }, verwalter)).status).toBe(200);
    expect((await json(await get(pfad))).quartalsfristen).toBeNull();
  });

  it("öffentliche Namen über HTTP", async () => {
    const antwort = await app.requestApi(`/funds/${ID.fonds}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ runwayWarningMonths: 9, quarterDeadlines: { dataDays: 15, valuationDays: 20, approvalDays: 25, filingDays: 25 } }),
    });
    expect(antwort.status).toBe(200);
    expect(await json(antwort)).toMatchObject({ runwayWarningMonths: 9, runwayCriticalMonths: 6, quarterDeadlines: { dataDays: 15, valuationDays: 20, approvalDays: 25, filingDays: 25 } });
  });
});
