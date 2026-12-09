import ExcelJS from "exceljs";
import { afterAll, beforeEach, expect, it } from "vitest";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { grundbestand, ID } from "./hilfen-instrumente";

const { db, pool } = oeffneTestdb();
const dateien = new Map<string, Uint8Array>();
const t = erstelleTestApp(db, { speicher: {
  schreibe: async (key, bytes) => { dateien.set(key, bytes); },
  lese: async (key) => dateien.get(key)!,
} });
const bearbeiter = person("budget-bearbeiter", { rollen: { [ID.fonds]: "bearbeiter" } });
const betrachter = person("budget-betrachter", { rollen: { [ID.fonds]: "betrachter" } });
const fremd = person("budget-fremd", { rollen: { [ID.anderer]: "bearbeiter" } });
const basis = `/investments/${ID.eigen}/metrics/budgets`;

beforeEach(async () => {
  await grundbestand(db);
  dateien.clear();
  for (const p of [bearbeiter, betrachter, fremd]) await legePersonAn(db, p);
});
afterAll(async () => { await leeren(db); await pool.end(); });

function upload(pfad: string, file: File, zusatz: Record<string, string> = {}, als: Testperson = bearbeiter) {
  const body = new FormData();
  body.append("file", file);
  for (const [k, v] of Object.entries(zusatz)) body.append(k, v);
  return t.requestApi(pfad, { method: "POST", body, als });
}

const csv = (text: string) => new File([text], "budget.csv", { type: "text/csv" });

it("prüft CSV und übernimmt eine Fassung atomar, einschließlich Datei und vorheriger Fassungen", async () => {
  const vorschau = `${basis}/preview`;
  const datei = csv("Kennzahlschlüssel;2027-Q1;2027-Q2\numsatz;12,50;24\n");
  const fehler = await json(await upload(vorschau, csv("Metric key;2027-Q1;2027-Q1\nunknown;2;3")));
  expect(fehler.digest).toBeNull();
  expect(fehler.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: "duplicate_period" }), expect.objectContaining({ code: "metric" })]));
  expect((await upload(vorschau, datei, {}, fremd)).status).toBe(403);
  expect((await upload(vorschau, datei, {}, betrachter)).status).toBe(403);

  const entwurf = await json(await upload(vorschau, datei));
  expect(entwurf.values[0]).toMatchObject({ key: "umsatz", nameDe: "Umsatz", period: "2027-Q1", value: "12.5" });
  expect(dateien.size).toBe(0);
  expect((await upload(basis, datei, { digest: "0".repeat(64), title: "Budget 2027" })).status).toBe(409);
  expect(dateien.size).toBe(0);
  const anlage = await upload(basis, datei, { digest: entwurf.digest, title: "Budget 2027" });
  expect(anlage.status).toBe(201);
  const fassung = await json(anlage);
  const wiederholung = await json(await upload(basis, datei, { digest: entwurf.digest, title: "Budget 2027" }));
  expect(wiederholung.id).toBe(fassung.id);
  const plan = async () => {
    const reihe = await json(await t.request(`/beteiligungen/${ID.eigen}/kennzahlen?von=2027-01-01&bis=2027-12-31`, { als: betrachter }));
    return reihe.kennzahlen.find((k: { schluessel: string }) => k.schluessel === "umsatz")?.punkte.flatMap((p: { plan: { wert: string } | null }) => p.plan?.wert ?? []) ?? [];
  };
  expect(await plan()).toEqual([]);
  const details = await json(await t.requestApi(`${basis}/${fassung.id}`, { als: betrachter }));
  expect(details.values).toHaveLength(2);
  expect((await t.requestApi(`/metrics/values/${details.values[0].id}/confirm`, { method: "POST", als: bearbeiter })).status).toBe(409);
  const review = (id: string, decision: string) => t.requestApi(`${basis}/${id}/review`, {
    als: bearbeiter, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }),
  });
  expect((await review(fassung.id, "confirmed")).status).toBe(200);
  expect(await plan()).toEqual(["12.5", "24"]);
  const aenderung = csv("Metric key,2027-Q1\numsatz,40");
  const v = await json(await upload(vorschau, aenderung));
  expect(v.issues).toContainEqual({ code: "replaces", severity: "warning", row: 2, column: 2 });
  const a = await json(await upload(basis, aenderung, { title: "Anpassung", digest: v.digest }));
  expect((await review(a.id, "discarded")).status).toBe(200);
  expect(await plan()).toEqual(["12.5", "24"]);
  const liste = await json(await t.requestApi(basis, { als: bearbeiter }));
  expect(liste.data).toMatchObject([{ version: 2, status: "discarded" }, { version: 1, status: "confirmed", fileName: "budget.csv" }]);
  const beleg = await t.requestApi(`/documents/${liste.data[1].documentId}/file`, { als: bearbeiter });
  expect(await beleg.text()).toBe(await datei.text());
});

it("meldet mehrdeutige Tausender- und Dezimalschreibweisen, akzeptiert eindeutige Zahlen", async () => {
  const datei = csv("Metric key;2027-Q1;2027-Q2;2027-Q3;2027-Q4\nmitarbeitende_vzae;1.250;1,250;1,2500;1250\nliquiditaet;;;1.250,50;1,250.50");
  const antwort = await json(await upload(`${basis}/preview`, datei));
  expect(antwort.digest).toBeNull();
  expect(antwort.issues.map((f: { code: string }) => f.code)).toEqual(["ambiguous_number", "ambiguous_number"]);
  expect(antwort.values.map((z: { value: string }) => z.value)).toEqual(["1.25", "1250", "1250.5", "1250.5"]);
  const prozent = csv("Metric key;2027;2028;2029\nesg_frauenanteil_leitung;1.250;1,250;1.2500");
  const vorschau = await json(await upload(`${basis}/preview`, prozent));
  expect(vorschau.issues.map((f: { code: string }) => f.code)).toEqual(["ambiguous_number", "ambiguous_number"]);
  expect(vorschau.values.map((z: { value: string }) => z.value)).toEqual(["1.25"]);
});

it("liefert eine XLSX-Vorlage, die nach dem Ausfüllen dieselbe Vorschau durchläuft", async () => {
  const antwort = await t.requestApi(`${basis}/template?year=2027&granularity=quarter&language=en`, { als: bearbeiter });
  expect(antwort.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await antwort.arrayBuffer()) as unknown as ExcelJS.Buffer);
  const blatt = wb.worksheets[0]!;
  expect((blatt.getRow(1).values as ExcelJS.CellValue[]).slice(1)).toEqual(["Metric key", "Name", "2027-Q1", "2027-Q2", "2027-Q3", "2027-Q4"]);
  blatt.eachRow((z) => {
    if (z.getCell(1).value === "umsatz") z.getCell(3).value = { formula: "22+20", result: 42 };
  });
  const datei = new File([new Uint8Array(await wb.xlsx.writeBuffer())], "budget.xlsx");
  const daten = await json(await upload(`${basis}/preview`, datei));
  expect(daten.digest).toHaveLength(64);
  expect(daten.issues).toMatchObject([{ code: "cached_formulas", severity: "warning" }]);
  expect(daten.values).toMatchObject([{ key: "umsatz", value: "42" }]);
  const anlage = await upload(basis, datei, { digest: daten.digest, title: "Excel-Budget" });
  expect(anlage.status).toBe(201);
});
