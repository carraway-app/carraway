import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { DateiSpeicher } from "../berichte/speicher";
import { json, oeffneTestdb } from "./hilfen";
import { erzeugePdf } from "./hilfen-dokumente";
import { grundbestand, ID } from "./hilfen-instrumente";
import { erstelleTestApp, legePersonAn, person, type TestApp, type Testperson } from "./hilfen-auth";

/**
 * Dokumente über alle Fonds (Entscheidung 535): `GET /documents` filtert nach Art des Ziels (`targetType` allein), nach Fonds (Verknüpfung zum Fonds oder
 * zu einer Beteiligung, einem Deal, einer Bewertung oder einem Vorgang des Fonds) und nach Klassifikation; die Filter wirken zusammen. Alle Daten sind
 * erfunden.
 */

const { db, pool } = oeffneTestdb();
let verzeichnis = "";
let t: TestApp;
const DEAL_F2 = "00000000-0000-4000-8000-0000000009d2";
const ids: Record<string, string> = {};

async function dokument(name: string, ziele: { typ: string; id: string }[], klassifikation = "sonstiges"): Promise<string> {
  const f = new FormData();
  f.append("datei", new File([new Uint8Array(erzeugePdf([`${name} ${Math.random().toString(36).slice(2)}`]))], `${name}.pdf`));
  f.append("ziele", JSON.stringify(ziele));
  f.append("klassifikation", klassifikation);
  const antwort = await t.request("/documents", { method: "POST", body: f });
  expect(antwort.status, await antwort.clone().text()).toBe(201);
  return (await json(antwort)).id as string;
}
/** Dokumente an Fonds Eins und Fonds Zwei, Rolle nur an Fonds Zwei. */
const NUR_ZWEI = person("dok-ueber-nur-zwei", { rollen: { [ID.anderer]: "betrachter" } });
async function liste(query: string, als?: Testperson): Promise<string[]> {
  const antwort = await t.requestApi(`/documents?${query}`, als ? { als } : {});
  expect(antwort.status, await antwort.clone().text()).toBe(200);
  return ((await json(antwort)).data as { id: string }[]).map((d) => d.id).sort();
}
const erwarte = (...namen: string[]) => namen.map((n) => ids[n]!).sort();

beforeAll(async () => {
  verzeichnis = await mkdtemp(join(tmpdir(), "carraway-dok-uebergreifend-"));
  t = erstelleTestApp(db, { speicher: new DateiSpeicher(verzeichnis) });
  await grundbestand(db);
  await db.insert(s.deal).values({ id: DEAL_F2, organisationId: ID.orgB, fondsId: ID.anderer, titel: "Deal im zweiten Fonds" });
  ids.fonds = await dokument("fondsvertrag", [{ typ: "fonds", id: ID.fonds }], "vertrag");
  ids.beteiligung = await dokument("beteiligungsvertrag", [{ typ: "beteiligung", id: ID.eigen }], "vertrag");
  ids.deal = await dokument("dealbeschluss", [{ typ: "deal", id: DEAL_F2 }], "beschluss");
  ids.organisation = await dokument("firmenbericht", [{ typ: "organisation", id: ID.orgC }], "bericht");
  // Ein Dokument an beiden Fonds: die Person mit Rolle nur an Fonds Zwei sieht es, aber nicht seine Verknüpfung zu Fonds Eins.
  ids.beide = await dokument("gemeinsam", [{ typ: "fonds", id: ID.fonds }, { typ: "deal", id: DEAL_F2 }], "vertrag");
  await legePersonAn(db, NUR_ZWEI);
});
afterAll(async () => {
  await rm(verzeichnis, { recursive: true, force: true });
  await pool.end();
});

describe("GET /documents über alle Fonds", () => {
  it("ohne Filter alle sichtbaren Dokumente", async () => {
    expect(await liste("")).toEqual(erwarte("fonds", "beteiligung", "deal", "organisation", "beide"));
  });

  it("Fonds: Verknüpfung zum Fonds oder zu seinen Datensätzen", async () => {
    expect(await liste(`fundId=${ID.fonds}`)).toEqual(erwarte("fonds", "beteiligung", "beide"));
    expect(await liste(`fundId=${ID.anderer}`)).toEqual(erwarte("deal", "beide"));
  });

  it("Art des Ziels allein und zusammen mit Fonds und Klassifikation", async () => {
    expect(await liste("targetType=investment")).toEqual(erwarte("beteiligung"));
    expect(await liste("targetType=organization")).toEqual(erwarte("organisation"));
    expect(await liste(`targetType=fund&fundId=${ID.fonds}`)).toEqual(erwarte("fonds", "beide"));
    expect(await liste(`targetType=deal&fundId=${ID.fonds}`)).toEqual([]);
    expect(await liste(`fundId=${ID.fonds}&classification=contract`)).toEqual(erwarte("fonds", "beteiligung", "beide"));
    expect(await liste("classification=resolution")).toEqual(erwarte("deal"));
  });

  it("Rechte: Filter auf einen Fonds oder ein Ziel ohne Recht antworten wie ohne Treffer (kein Rückschluss auf unsichtbare Verknüpfungen)", async () => {
    expect(await liste("", NUR_ZWEI)).toEqual(erwarte("deal", "beide"));
    expect(await liste(`fundId=${ID.anderer}`, NUR_ZWEI)).toEqual(erwarte("deal", "beide"));
    expect(await liste(`fundId=${ID.fonds}`, NUR_ZWEI)).toEqual([]);
    expect(await liste("targetType=fund", NUR_ZWEI)).toEqual([]);
    expect(await liste(`targetType=fund&targetId=${ID.fonds}`, NUR_ZWEI)).toEqual([]);
  });

  it("Ziel-ID ohne Art oder zusammen mit Fonds wird abgelehnt", async () => {
    expect((await t.requestApi(`/documents?targetId=${ID.eigen}`)).status).toBe(400);
    expect((await t.requestApi(`/documents?targetType=investment&targetId=${ID.eigen}&fundId=${ID.fonds}`)).status).toBe(400);
  });
});
