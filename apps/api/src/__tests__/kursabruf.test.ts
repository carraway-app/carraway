import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";
import { grundbestand, ID } from "./hilfen-instrumente";
import { ezbAdresse, ezbXmlZuKursdatei, holeEzbKurse } from "../waehrung/ezb-abruf";
import { leseKursdatei } from "../waehrung/kursdatei";
import { fuehreKursAbrufAus } from "../waehrung/kursabruf";

// Kein echter Netzzugriff: Alle Abrufe laufen über eine gespeicherte Beispieldatei (erfundene Kurse im Aufbau der EZB-Dateien).
const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);

const ADMIN = person("ka-admin", { globalVerwalter: true });
const bearbeiter = person("ka-bearbeiter", { rollen: { [ID.fonds]: "bearbeiter" } });

const tag = (datum: string, kurse: Record<string, string>) => `<Cube time="${datum}">${Object.entries(kurse).map(([c, r]) => `<Cube currency="${c}" rate="${r}"/>`).join("")}</Cube>`;
const xml = (...tage: string[]) => `<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref"><gesmes:subject>Reference rates</gesmes:subject><Cube>${tage.join("")}</Cube></gesmes:Envelope>`;
const HISTORIE = xml(tag("2026-09-30", { USD: "1.1000", JPY: "160.50", GBP: "0.8600" }), tag("2026-09-29", { JPY: "159.90", GBP: "0.8590" }), tag("2026-09-28", { USD: "1.0850", JPY: "159.10" }));
const TAEGLICH = xml(tag("2026-09-30", { USD: "1.1000", JPY: "160.50", GBP: "0.8600" }));

const antwort = (inhalt: string, status = 200) => async () => new Response(inhalt, { status });
const als = (fn: ReturnType<typeof antwort> | (() => Promise<never>)) => vi.fn(fn) as unknown as typeof fetch;

beforeEach(async () => {
  await grundbestand(db);
  for (const p of [ADMIN, bearbeiter]) await legePersonAn(db, p);
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Abruf der EZB-Referenzkurse", () => {
  it("macht aus dem XML-Aufbau eine Kursdatei, die der vorhandene Dateiimport liest", () => {
    const r = ezbXmlZuKursdatei(HISTORIE);
    expect(r.tage).toBe(3);
    expect(r.inhalt.split("\n")[0]).toBe("Date,GBP,JPY,USD");
    const gelesen = leseKursdatei(r.inhalt);
    expect(gelesen).toMatchObject({ format: "ezb", zeilen: 3 });
    expect(gelesen.eintraege).toHaveLength(7);
    expect(gelesen.fehler).toEqual([]);
  });

  it("ein unerwarteter Aufbau ist ein Fehler der Quelle", () => {
    expect(() => ezbXmlZuKursdatei("<html>Wartung</html>")).toThrowError(/unexpected response/);
  });

  it("nur HTTPS, Zieladresse überschreibbar", () => {
    expect(ezbAdresse("taeglich", {}).href).toBe("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml");
    expect(ezbAdresse("historie", { KURSE_ABRUF_URL_HISTORIE: "https://spiegel.example/hist.xml" }).host).toBe("spiegel.example");
    expect(() => ezbAdresse("taeglich", { KURSE_ABRUF_URL_TAEGLICH: "http://spiegel.example/daily.xml" })).toThrowError(/only https/);
    expect(() => ezbAdresse("taeglich", { KURSE_ABRUF_URL_TAEGLICH: "kein url" })).toThrowError(/invalid address/);
  });

  it("Fehler der Verbindung, Statuscodes und zu große Antworten werden verständlich gemeldet", async () => {
    const abbruch = () => Promise.reject(Object.assign(new Error("aborted"), { name: "TimeoutError" }));
    await expect(holeEzbKurse("taeglich", { fetchFn: als(abbruch) })).rejects.toMatchObject({ code: "rate_source_unavailable", message: expect.stringContaining("timeout") });
    await expect(holeEzbKurse("taeglich", { fetchFn: als(antwort("", 503)) })).rejects.toMatchObject({ code: "rate_source_unavailable" });
    await expect(holeEzbKurse("taeglich", { fetchFn: als(antwort("x".repeat(1_100_000))) })).rejects.toMatchObject({ code: "rate_source_invalid" });
    await expect(holeEzbKurse("taeglich", { fetchFn: als(antwort("<html/>")) })).rejects.toMatchObject({ code: "rate_source_invalid" });
    const ok = await holeEzbKurse("taeglich", { fetchFn: als(antwort(TAEGLICH)) });
    expect(ok).toMatchObject({ tage: 1, dateiname: "ecb-eurofxref-daily" });
  });
});

describe("Einstellung und Historie per Button", () => {
  const anfrage = (pfad: string, methode: string, koerper?: unknown, wer = ADMIN) =>
    t.requestApi(pfad, { method: methode, als: wer, headers: { "content-type": "application/json" }, ...(koerper === undefined ? {} : { body: JSON.stringify(koerper) }) });

  it("Standard ist aus; der Haken wird gespeichert, nur globale Verwalter, mit Eintrag im Änderungsprotokoll", async () => {
    expect(await json(await anfrage("/exchange-rates/auto-import", "GET"))).toMatchObject({ active: false, lastRunAt: null, lastResult: null });
    expect((await anfrage("/exchange-rates/auto-import", "GET", undefined, bearbeiter)).status).toBe(403);
    expect((await anfrage("/exchange-rates/auto-import", "PUT", { active: true }, bearbeiter)).status).toBe(403);
    expect((await anfrage("/exchange-rates/auto-import", "PUT", { active: "ja" })).status).toBe(400);
    expect(await json(await anfrage("/exchange-rates/auto-import", "PUT", { active: true }))).toMatchObject({ active: true });
    expect(await json(await anfrage("/exchange-rates/auto-import", "GET"))).toMatchObject({ active: true });
    await anfrage("/exchange-rates/auto-import", "PUT", { active: true }); // unverändert: kein weiterer Eintrag
    expect(await json(await anfrage("/exchange-rates/auto-import", "PUT", { active: false }))).toMatchObject({ active: false });
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM aenderung WHERE tabelle = 'kurs_import_einstellung'`)).rows[0]).toEqual({ n: 2 });
  });

  it("die Historie wird mit Vorschau geholt und übernommen, wiederholt ändert sich nichts; Einschränkung auf Währungen und Beginn", async () => {
    vi.stubGlobal("fetch", als(antwort(HISTORIE)));
    expect((await anfrage("/exchange-rates/import/ecb", "POST", {}, bearbeiter)).status).toBe(403);
    const vorschau = await anfrage("/exchange-rates/import/ecb", "POST", {});
    expect(vorschau.status).toBe(200);
    expect(await json(vorschau)).toMatchObject({ format: "ecb", read: 7, newCount: 7, applied: false });
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM wechselkurs`)).rows[0]).toEqual({ n: 0 });
    const eng = await anfrage("/exchange-rates/import/ecb", "POST", { preview: false, currencies: ["GBP"], since: "2026-09-29" });
    expect(eng.status).toBe(201);
    expect(await json(eng)).toMatchObject({ selected: 2, newCount: 2, applied: true });
    expect((await db.execute(sql`SELECT quelle::text AS quelle, quelle_datei FROM wechselkurs LIMIT 1`)).rows[0]).toEqual({ quelle: "import", quelle_datei: "ecb-eurofxref-hist" });
    const voll = await json(await anfrage("/exchange-rates/import/ecb", "POST", { preview: false }));
    expect(voll).toMatchObject({ newCount: 5, unchanged: 2, conflictCount: 0 });
    expect(await json(await anfrage("/exchange-rates/import/ecb", "POST", { preview: false }))).toMatchObject({ newCount: 0, unchanged: 7 });
  });

  it("ohne Netz oder bei ungültiger Antwort kommt eine verständliche Fehlermeldung", async () => {
    vi.stubGlobal("fetch", als(() => Promise.reject(new TypeError("fetch failed"))));
    const kein = await anfrage("/exchange-rates/import/ecb", "POST", {});
    expect(kein.status).toBe(502);
    expect((await json(kein)).error.code).toBe("rate_source_unavailable");
    vi.stubGlobal("fetch", als(antwort("<html/>")));
    expect((await json(await anfrage("/exchange-rates/import/ecb", "POST", {}))).error.code).toBe("rate_source_invalid");
  });
});

describe("Geplanter Lauf", () => {
  const einschalten = (aktiv: boolean) => db.execute(sql`INSERT INTO kurs_import_einstellung (id, aktiv) VALUES (1, ${aktiv}) ON CONFLICT (id) DO UPDATE SET aktiv = ${aktiv}`);
  const zeilen = async () => ((await db.execute(sql`SELECT count(*)::int AS n FROM wechselkurs`)).rows[0] as { n: number }).n;

  it("ohne Haken passiert nichts und es wird nichts abgerufen", async () => {
    const abruf = als(antwort(TAEGLICH));
    expect(await fuehreKursAbrufAus(db, { fetchFn: abruf })).toEqual({ ausgefuehrt: false, neu: 0, abweichend: 0 });
    await einschalten(false);
    expect((await fuehreKursAbrufAus(db, { fetchFn: abruf })).ausgefuehrt).toBe(false);
    expect(abruf).not.toHaveBeenCalled();
    expect(await zeilen()).toBe(0);
  });

  it("mit Haken legt der Lauf neue Kurse an, ein zweiter Lauf am selben Tag ändert nichts; das Ergebnis steht am Zustand", async () => {
    await einschalten(true);
    const jetzt = new Date("2026-09-30T15:15:00Z");
    expect(await fuehreKursAbrufAus(db, { fetchFn: als(antwort(TAEGLICH)), jetzt })).toEqual({ ausgefuehrt: true, neu: 3, abweichend: 0 });
    expect(await zeilen()).toBe(3);
    expect((await db.execute(sql`SELECT erfasst_von, quelle::text AS quelle FROM wechselkurs LIMIT 1`)).rows[0]).toEqual({ erfasst_von: "system", quelle: "import" });
    expect(await fuehreKursAbrufAus(db, { fetchFn: als(antwort(TAEGLICH)), jetzt })).toEqual({ ausgefuehrt: true, neu: 0, abweichend: 0 });
    expect(await zeilen()).toBe(3);
    const zustand = await json(await t.requestApi("/exchange-rates/auto-import", { method: "GET", als: ADMIN }));
    expect(zustand).toMatchObject({ active: true, lastResult: "ok", lastError: null, lastNewCount: 0, lastConflictCount: 0, lastRunAt: jetzt.toISOString() });
  });

  it("ein abweichender Kurs wird gemeldet und nicht überschrieben", async () => {
    await einschalten(true);
    await fuehreKursAbrufAus(db, { fetchFn: als(antwort(TAEGLICH)) });
    const lauf = await fuehreKursAbrufAus(db, { fetchFn: als(antwort(TAEGLICH.replace("1.1000", "1.1111"))) });
    expect(lauf).toEqual({ ausgefuehrt: true, neu: 0, abweichend: 1 });
    expect((await db.execute(sql`SELECT kurs::text AS kurs FROM wechselkurs WHERE quote = 'USD'`)).rows).toEqual([{ kurs: "1.10000000" }]);
  });

  it("ein Fehler wird am Zustand vermerkt und weitergereicht, damit der Job wiederholt wird", async () => {
    await einschalten(true);
    await expect(fuehreKursAbrufAus(db, { fetchFn: als(antwort("", 500)) })).rejects.toMatchObject({ code: "rate_source_unavailable" });
    const zustand = await json(await t.requestApi("/exchange-rates/auto-import", { method: "GET", als: ADMIN }));
    expect(zustand).toMatchObject({ active: true, lastResult: "error", lastError: "rate_source_unavailable", lastNewCount: 0 });
    expect(zustand.lastRunAt).not.toBeNull();
  });
});
