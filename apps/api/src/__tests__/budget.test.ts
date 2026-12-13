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

it("grenzt Budget-Uploads ab: Dateiart nach Inhalt, Größe, Rechte, Zuordnung, offener Entwurf und leere Dateien (#562)", async () => {
  const vorschau = `${basis}/preview`;
  // Dateiart nach Inhalt, nicht nach Name: ein PNG mit Endung .csv und ein PDF werden nicht gelesen.
  const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])], "budget.csv", { type: "text/csv" });
  const pdf = new File(["%PDF-1.7\n1 0 obj\n<<>>\nendobj\n"], "budget.pdf", { type: "application/pdf" });
  for (const datei of [png, pdf]) {
    const antwort = await upload(vorschau, datei);
    expect(antwort.status, datei.name).toBe(422);
    expect((await json(antwort)).error.code).toBe("import_file_unreadable");
  }
  // Größe: 2 MB sind die Grenze, auch beim Anlegen (knapp darüber die Feldprüfung, deutlich darüber schon die Grenze der Anfrage).
  for (const groesse of [2 * 1024 * 1024 + 1, 3 * 1024 * 1024]) {
    const gross = new File([new Uint8Array(groesse).fill(0x41)], "budget.csv", { type: "text/csv" });
    expect([400, 413]).toContain((await upload(vorschau, gross)).status);
    expect([400, 413]).toContain((await upload(basis, gross, { digest: "0".repeat(64), title: "Zu groß" })).status);
  }

  // Eine Datei ohne Werte legt keine leere Fassung an.
  const leer = csv("Kennzahlschlüssel;2027-Q1\n");
  const leereVorschau = await json(await upload(vorschau, leer));
  expect(leereVorschau).toMatchObject({ digest: null, values: [], issues: [expect.objectContaining({ code: "empty", severity: "error" })] });
  expect((await upload(basis, leer, { digest: "0".repeat(64), title: "Leer" })).status).toBe(409);
  expect((await json(await t.requestApi(basis, { als: bearbeiter }))).data).toEqual([]);
  expect(dateien.size).toBe(0);

  const datei = csv("Kennzahlschlüssel;2027-Q1\numsatz;10\n");
  const { digest } = await json(await upload(vorschau, datei));
  for (const als of [betrachter, fremd]) expect((await upload(basis, datei, { digest, title: "Budget" }, als)).status).toBe(403);
  const fassung = await json(await upload(basis, datei, { digest, title: "Budget" }));
  // Solange ein Entwurf offen ist, gibt es keine zweite Fassung, und auch keine Datei im Speicher.
  const anderer = csv("Kennzahlschlüssel;2027-Q1\numsatz;11\n");
  expect((await json(await upload(vorschau, anderer))).digest).toBeNull();
  const zweite = await upload(basis, datei, { digest, title: "Budget, zweite Fassung" });
  expect(zweite.status).toBe(409);
  expect((await json(zweite)).error.code).toBe("budget_draft_exists");
  expect(dateien.size).toBe(1);

  // Fremde Fassungen: Prüfen und Lesen nur an der eigenen Beteiligung und mit Rechten an ihrem Fonds.
  const review = (pfad: string, als: Testperson) => t.requestApi(`${pfad}/review`, {
    als, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision: "confirmed" }),
  });
  expect((await review(`${basis}/${fassung.id}`, betrachter)).status).toBe(403);
  expect((await review(`${basis}/${fassung.id}`, fremd)).status).toBe(403);
  expect((await review(`/investments/${ID.darlehen}/metrics/budgets/${fassung.id}`, bearbeiter)).status).toBe(404);
  expect((await t.requestApi(`/investments/${ID.darlehen}/metrics/budgets/${fassung.id}`, { als: bearbeiter })).status).toBe(404);
  expect((await t.requestApi(`${basis}/${fassung.id}`, { als: fremd })).status).toBe(403);
  expect((await json(await t.requestApi(basis, { als: bearbeiter }))).data).toMatchObject([{ id: fassung.id, status: "draft" }]);
});
