import ExcelJS from "exceljs";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";
import { leeren, oeffneTestdb } from "./hilfen";
import { aufrufe, BANKVERBINDUNG, ID, json } from "./hilfen-instrumente";

/** Kapitalkontoauszug je Investor und Stichtag (Issue #613). Alle Daten sind erfunden. */

const { db, pool } = oeffneTestdb();
const { get, post } = aufrufe(erstelleTestApp(db, { speicher: { schreibe: async () => {}, lese: async () => new Uint8Array() } }));
const F = ID.fonds;

const erfasser = person("ka-erfasser", { rollen: { [F]: "bearbeiter" } });
const pruefer = person("ka-pruefer", { rollen: { [F]: "freigeber" } });
const betrachter = person("ka-betrachter", { rollen: { [F]: "betrachter" } });
const fremd = person("ka-fremd", { rollen: {} });

const abruf = (valueDate: string, amount: string) =>
  post(`/funds/${F}/postings`, { kind: "fund_posting", type: "capital_call", valueDate, dueDate: valueDate, amount }, erfasser);
const auszug = (abfrage: string, als = betrachter) => get(`/funds/${F}/capital-accounts/statements?asOf=2025-12-31&${abfrage}`, als);

async function pdfText(antwort: Response) {
  const dokument = await getDocumentProxy(new Uint8Array(await antwort.arrayBuffer()));
  const ergebnis = await extractText(dokument, { mergePages: true });
  return { text: ergebnis.text.replace(/\s+/g, " "), seiten: ergebnis.totalPages };
}

beforeEach(async () => {
  await leeren(db);
  await db.insert(s.fonds).values({ ...BANKVERBINDUNG, id: F, name: "Beispielfonds", kurzname: "BF", vintage: 2024, zeichnungskapital: "1000000", kapitalfreigaben: 1 });
  await db.insert(s.organisation).values([{ id: ID.orgA, name: "Investor A", art: "investor" }, { id: ID.orgB, name: "Investor B", art: "investor" }]);
  await db.insert(s.fondsZeichnung).values([
    { fondsId: F, organisationId: ID.orgA, zusage: "600000", anteil: "0.6" },
    { fondsId: F, organisationId: ID.orgB, zusage: "400000", anteil: "0.4" },
  ]);
  for (const p of [erfasser, pruefer, betrachter, fremd]) await legePersonAn(db, p);
  // Ein freigegebener Abruf zählt, ein offener Entwurf nicht.
  const entwurf = (await json(await abruf("2025-03-01", "100000"))).draft;
  expect((await post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer)).status).toBe(201);
  expect((await abruf("2025-06-01", "50000")).status).toBe(201);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Kapitalkontoauszug", () => {
  it("Excel trägt dieselben Zahlen wie die Kapitalkonten, ohne offene Entwürfe", async () => {
    // Die Testhilfe liefert Fondspfade mit deutschen Schlüsseln.
    const konten = (await json(await get(`/funds/${F}/capital-accounts?asOf=2025-12-31`, betrachter))).konten as Record<string, string | null>[];
    const antwort = await auszug("format=xlsx");
    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toContain("spreadsheetml");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await antwort.arrayBuffer()) as ArrayBuffer);
    const blatt = wb.getWorksheet("Kapitalkonten")!;
    const kopf = (blatt.getRow(1).values as unknown[]).slice(1) as string[];
    const spalte = (name: string) => kopf.indexOf(name) + 1;
    expect(konten).toHaveLength(2);
    for (const [i, k] of konten.entries()) {
      const zeile = blatt.getRow(i + 2);
      expect(zeile.getCell(1).value).toBe(k.investor);
      expect(zeile.getCell(spalte("Zusage")).value).toBe(Number(k.zusage));
      expect(zeile.getCell(spalte("Abgerufen")).value).toBe(Number(k.abgerufen));
      expect(zeile.getCell(spalte("Eingezahlt")).value).toBe(Number(k.eingezahlt));
      expect(zeile.getCell(spalte("Offene Zusage")).value).toBe(Number(k.offeneZusage));
      expect(zeile.getCell(spalte("Ausgeschüttet")).value).toBe(Number(k.ausgeschuettet));
    }
    // Nur der freigegebene Abruf über 100.000: Investor A trägt 60 %.
    expect(konten[0]).toMatchObject({ investor: "Investor A", abgerufen: "60000.00" });
  });

  it("liefert den Einzelauszug als PDF in beiden Sprachen und den gesammelten mit einer Seite je Investor", async () => {
    const einzeln = await auszug(`organizationId=${ID.orgA}`);
    expect(einzeln.status).toBe(200);
    expect(einzeln.headers.get("content-disposition")).toContain("Kapitalkontoauszug_BF_2025-12-31_Investor-A.pdf");
    const de = await pdfText(einzeln);
    expect(de.seiten).toBe(1);
    expect(de.text).toContain("Kapitalkontoauszug");
    expect(de.text).toContain("Investor A");
    expect(de.text).toContain("60.000,00");
    expect(de.text).not.toContain("Investor B");
    const en = await pdfText(await auszug(`organizationId=${ID.orgB}&language=en`));
    expect(en.text).toContain("Capital account statement");
    expect(en.text).toContain("40,000.00");
    const alle = await pdfText(await auszug(""));
    expect(alle.seiten).toBe(2);
  });

  it("prüft Rechte und Investor", async () => {
    expect((await auszug("", fremd)).status).toBe(403);
    expect((await auszug(`organizationId=${ID.orgC}`)).status).toBe(404);
  });
});
