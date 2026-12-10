import { sql } from "drizzle-orm";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";
import { leeren, oeffneTestdb } from "./hilfen";
import { aufrufe, BANKVERBINDUNG, ID, json } from "./hilfen-instrumente";

/** Versandfertige Mitteilungen (Issue #612): Bankverbindung, Aufschlüsselung, Verrechnung, Vorschau. Alle Daten sind erfunden. */

const { db, pool } = oeffneTestdb();
const dateien = new Map<string, Uint8Array>();
const app = erstelleTestApp(db, { speicher: { schreibe: async (k, b) => { dateien.set(k, b); }, lese: async (k) => dateien.get(k)! } });
const { post, patch, get } = aufrufe(app, { kapitalSofortFreigeben: true });
const F = ID.fonds;
const freigeber = person("mv-freigeber", { rollen: { [F]: "freigeber" } });
const betrachter = person("mv-betrachter", { rollen: { [F]: "betrachter" } });

const fehler = async (antwort: Response) => (await json(antwort)).error.code as string;
const anzahl = async (tabelle: string) => Number((await db.execute(sql.raw(`SELECT count(*)::int AS n FROM ${tabelle}`))).rows[0]!.n);
async function pdfText(antwort: Response) {
  const dokument = await getDocumentProxy(new Uint8Array(await antwort.arrayBuffer()));
  return (await extractText(dokument, { mergePages: true })).text.replace(/\s+/g, " ");
}
const buche = async (koerper: Record<string, unknown>) =>
  (await json(await post(`/funds/${F}/postings`, { kind: "fund_posting", ...koerper }))).movement.id as string;

beforeEach(async () => {
  await leeren(db);
  dateien.clear();
  await db.insert(s.fonds).values({ id: F, name: "Beispielfonds Versand", kurzname: "BFV", vintage: 2024, zeichnungskapital: "1000000" });
  await db.insert(s.organisation).values([{ id: ID.orgA, name: "Investor A", art: "investor" }, { id: ID.orgB, name: "Investor B", art: "investor" }]);
  await db.insert(s.fondsZeichnung).values([
    { fondsId: F, organisationId: ID.orgA, zusage: "600000", anteil: "0.6" },
    { fondsId: F, organisationId: ID.orgB, zusage: "400000", anteil: "0.4" },
  ]);
  for (const p of [freigeber, betrachter]) await legePersonAn(db, p);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Bankverbindung des Fonds", () => {
  it("prüft die IBAN, speichert sie ohne Leerzeichen und zeigt sie in den Fondsdaten", async () => {
    const falsch = await patch(`/funds/${F}`, { bankIban: "DE89 3704 0044 0532 0130 01" });
    expect(falsch.status).toBe(400);
    const ok = await patch(`/funds/${F}`, { bankAccountHolder: "Beispielfonds Versand GmbH & Co. KG", bankIban: "de89 3704 0044 0532 0130 00", bankBic: "cobadeffxxx", address: "Musterweg 2\n20095 Hamburg" });
    expect(ok.status).toBe(200);
    expect(await json(await get(`/funds/${F}`))).toMatchObject({ bankIban: "DE89370400440532013000", bankBic: "COBADEFFXXX", bankKontoinhaber: "Beispielfonds Versand GmbH & Co. KG", anschrift: "Musterweg 2\n20095 Hamburg" }); // Fixture-Pfad: interne Namen
  });

  it("ohne Bankverbindung gibt es keine Mitteilung zu einem Abruf, eine Ausschüttung braucht sie nicht", async () => {
    const abruf = await buche({ type: "capital_call", valueDate: "2025-01-01", amount: "100000" });
    const ohne = await post(`/funds/${F}/movements/${abruf}/notices/approve`, { language: "de" }, freigeber);
    expect(ohne.status).toBe(409);
    expect(await fehler(ohne)).toBe("fund_bank_details_missing");
    const ausschuettung = await buche({ type: "distribution", valueDate: "2025-06-01", amount: "10000" });
    expect((await post(`/funds/${F}/movements/${ausschuettung}/notices/approve`, { language: "de" }, freigeber)).status).toBe(201);
  });
});

describe("Aufschlüsselung, Verrechnung und Vorschau", () => {
  beforeEach(async () => {
    await db.update(s.fonds).set({ ...BANKVERBINDUNG, anschrift: "Musterweg 2\n20095 Hamburg" });
  });

  it("lehnt eine Aufschlüsselung ab, deren Summe nicht den Betrag ergibt", async () => {
    const antwort = await post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate: "2025-01-01", amount: "100000", items: [{ type: "investment", amount: "90000" }] });
    expect(antwort.status).toBe(400);
    expect(await fehler(antwort)).toBe("breakdown_sum_mismatch");
  });

  it("Vorschau in beiden Sprachen mit Positionen, Verrechnung und Bankverbindung; sie speichert nichts", async () => {
    const frueher = await buche({ type: "capital_call", valueDate: "2025-01-01", dueDate: "2025-01-15", amount: "10000" });
    // Investor A zahlt den früheren Abruf nur zum Teil: 1.000 von 6.000 bleiben offen.
    await post(`/fund-movements/${frueher}/payments`, { organizationId: ID.orgA, amount: "5000", valueDate: "2025-01-15" });
    const ausschuettung = await buche({ type: "distribution", valueDate: "2025-03-01", amount: "5000" });
    const abruf = await buche({
      type: "capital_call", valueDate: "2025-03-01", dueDate: "2025-03-15", amount: "100000",
      items: [{ type: "investment", amount: "90000" }, { type: "management_fee", amount: "7500" }, { type: "fund_expense", amount: "2500" }],
    });
    const optionen = { includeOutstanding: true, offsetDistributionId: ausschuettung, organizationId: ID.orgA };
    const de = await post(`/funds/${F}/movements/${abruf}/notices/preview`, { language: "de", ...optionen }, betrachter);
    expect(de.status).toBe(200);
    expect(de.headers.get("content-type")).toBe("application/pdf");
    const text = await pdfText(de);
    // 60.000 Anteil (54.000 Anlage, 4.500 Vergütung, 1.500 Kosten) + 1.000 offen − 3.000 Ausschüttung = 58.000
    for (const erwartet of ["ENTWURF", "Musterweg 2", "Investor A", "Anlage", "54.000,00", "Verwaltungsvergütung", "4.500,00", "Fondskosten", "1.500,00",
      "Zuzüglich offene Beträge früherer Abrufe", "1.000,00", "Abzüglich verrechnete Ausschüttung vom 01.03.2025", "3.000,00", "Von Ihnen zu überweisen", "58.000,00",
      "Zahlungsfrist", "15.03.2025", "DE89 3704 0044 0532 0130 00"]) {
      expect(text, erwartet).toContain(erwartet);
    }
    const en = await pdfText(await post(`/funds/${F}/movements/${abruf}/notices/preview`, { language: "en", ...optionen }, betrachter));
    for (const erwartet of ["DRAFT", "Capital call notice", "Investments", "Management fee", "Fund expenses", "Amount for you to transfer", "58,000.00", "Payment deadline"]) {
      expect(en, erwartet).toContain(erwartet);
    }
    expect(await anzahl("fonds_mitteilung")).toBe(0);
    expect(dateien.size).toBe(0);
  });

  it("gibt mit Verrechnung frei; die gespeicherte Mitteilung behält den gebuchten Anteil, das Protokoll die Wahl", async () => {
    const ausschuettung = await buche({ type: "distribution", valueDate: "2025-03-01", amount: "5000" });
    const abruf = await buche({ type: "capital_call", valueDate: "2025-03-01", amount: "100000" });
    const antwort = await post(`/funds/${F}/movements/${abruf}/notices/approve`, { language: "de", offsetDistributionId: ausschuettung }, freigeber);
    expect(antwort.status).toBe(201);
    const zeilen = await db.select({ organisationId: s.fondsMitteilung.organisationId, betrag: s.fondsMitteilung.betrag }).from(s.fondsMitteilung);
    expect(zeilen.map((z) => z.betrag).sort()).toEqual(["40000.00", "60000.00"]);
    const protokoll = await db.execute<{ nachher: Record<string, unknown> }>(sql`SELECT nachher FROM aenderung WHERE aktion = 'mitteilungen_freigeben'`);
    expect(protokoll.rows[0]!.nachher).toMatchObject({ gegenbewegungId: ausschuettung, offeneVerrechnen: false });
  });

  it("verrechnet nur eine nicht stornierte Ausschüttung desselben Fonds mit einem Abruf", async () => {
    const abruf = await buche({ type: "capital_call", valueDate: "2025-03-01", amount: "100000" });
    const anderer = await buche({ type: "capital_call", valueDate: "2025-03-02", amount: "1000" });
    const antwort = await post(`/funds/${F}/movements/${abruf}/notices/preview`, { language: "de", offsetDistributionId: anderer }, betrachter);
    expect(antwort.status).toBe(409);
    expect(await fehler(antwort)).toBe("notice_offset_invalid");
  });
});
