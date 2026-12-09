import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { literal, setzePdf } from "@carraway/berichte";
import { dokument, kennzahlAbfrageDatei, kennzahlWert, wertQuelle } from "@carraway/db";
import { DateiSpeicher } from "../berichte/speicher";
import { verarbeiteOfficeTexte } from "../dokumente/nachverarbeitung";
import { erstelleTestApp, person } from "./hilfen-auth";
import { grundbestand, ID } from "./hilfen-instrumente";
import { leeren, oeffneTestdb, json } from "./hilfen";

const { db, pool } = oeffneTestdb();
const periode = { periodStart: "2026-07-01", periodEnd: "2026-09-30" };
let verzeichnis: string;
let speicher: DateiSpeicher;
let app: ReturnType<typeof erstelleTestApp>;
beforeAll(async () => {
  verzeichnis = await mkdtemp(join(tmpdir(), "carraway-kennzahl-dokumente-"));
  speicher = new DateiSpeicher(verzeichnis);
  app = erstelleTestApp(db, { speicher });
});
beforeEach(() => grundbestand(db));
afterAll(async () => {
  await leeren(db);
  await pool.end();
  await rm(verzeichnis, { recursive: true, force: true });
});

const vorschau = (e: object, id: string = ID.eigen) => app.requestEnglisch(`/investments/${id}/metrics/document-suggestions`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...periode, ...e }),
});

function pdf(zeilen: string[]) {
  return setzePdf('#set document(title: "Synthetische BWA", date: datetime(year: 2026, month: 9, day: 30))\n' +
    zeilen.map((z) => `#block[#(${literal(z)})]`).join("\n"));
}

it("liest ein internes BWA-PDF aus und übernimmt nur ausgewählte Werte mit Fundstelle", async () => {
  const byte = pdf([
    "BWA", "Berichtszeitraum: 01.07.2026 bis 30.09.2026", "Beträge in EUR",
    "Umsatzerlöse 65.100,00", "Betriebsergebnis -4.500,00",
  ]);
  const body = new FormData();
  body.set("file", new File([new Uint8Array(byte)], "synthetische-bwa.pdf"));
  body.set("targets", JSON.stringify([{ type: "investment", id: ID.eigen }]));
  const upload = await app.requestEnglisch("/documents", { method: "POST", body });
  expect(upload.status, await upload.clone().text()).toBe(201);
  const { id: documentId } = await json(upload);
  const e = { type: "bwa", documentId };
  const vorher = await vorschau(e);
  expect(vorher.status, await vorher.clone().text()).toBe(200);
  expect(await json(vorher)).toMatchObject({
    status: "review", missing: ["preliminary_result"], proposals: [
      { key: "revenue", value: "65100.00", evidence: [{ page: 1, quote: "Umsatzerlöse 65.100,00" }] },
      { key: "operating_result", value: "-4500.00" },
    ],
  });
  expect(await db.select().from(kennzahlWert)).toHaveLength(0);
  expect((await vorschau(e, ID.darlehen)).status).toBe(404);
  expect((await vorschau({ ...e, selected: [{ key: "revenue", value: "1.00" }] })).status).toBe(409);
  expect((await vorschau({ ...e, selected: [{ key: "operating_result", value: "-4500.00" }] })).status).toBe(200);
  const [entwurf] = await db.select().from(kennzahlWert);
  expect(entwurf).toMatchObject({ status: "entwurf", quelle: "import", wert: "-4500" });
  expect(await db.select().from(wertQuelle)).toMatchObject([{ dokumentId: documentId, seite: 1, objektId: entwurf!.id }]);
  const bestaetigt = await app.requestEnglisch(`/metrics/values/${entwurf!.id}/confirm`, { method: "POST" });
  expect(bestaetigt.status).toBe(200);
});

it("verknüpft die extern eingereichte SuSa mit ihrer Periode und prüft gewählte Bankkonten", async () => {
  const a = await app.requestEnglisch(`/investments/${ID.eigen}/metrics/metric-requests`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ periodFrom: periode.periodStart, periodTo: periode.periodEnd, dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), metricKeys: ["revenue"] }),
    als: person("erfassung", { globalVerwalter: true }),
  });
  expect(a.status, await a.clone().text()).toBe(201);
  const { link } = await json(a);
  const mappe = new ExcelJS.Workbook();
  const blatt = mappe.addWorksheet("SuSa");
  blatt.addRows([["Stichtag", "30.09.2026"], ["Einheit", "EUR"], ["Konto", "Bezeichnung", "Saldo"], ["1200", "Bank", "123400.00"], ["9999", "Andere Position", "1000.00"]]);
  const body = new FormData();
  body.set("file", new File([new Uint8Array(await mappe.xlsx.writeBuffer())], "synthetische-susa.xlsx"));
  const upload = await app.requestEnglisch(`/external/requests/${link.token}/documents`, { method: "POST", body, als: null });
  expect(upload.status, await upload.clone().text()).toBe(201);
  expect(await verarbeiteOfficeTexte(db, speicher)).toEqual({ verarbeitet: 1, fehler: 0 });
  const [d] = await db.select().from(dokument);
  expect(await db.select().from(kennzahlAbfrageDatei)).toMatchObject([{ dokumentId: d!.id }]);
  const e = { type: "trialBalance", documentId: d!.id, bankAccounts: ["1200"] };
  expect(await json(await vorschau(e))).toMatchObject({ status: "review", proposals: [{ key: "cash_position", value: "123400.00" }] });
  expect(await json(await vorschau({ ...e, bankAccounts: ["1200", "1300"] }))).toMatchObject({ status: "manual_review", missing: ["cash_position"], proposals: [] });
  expect(await json(await vorschau({ ...e, periodStart: "2026-08-01", periodEnd: "2026-08-31" }))).toMatchObject({ status: "period_mismatch", proposals: [] });
});
