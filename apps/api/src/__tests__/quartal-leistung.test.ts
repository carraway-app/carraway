import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { median, messeInRunden, perzentil } from "./hilfen-leistung";

/**
 * Leistung von Quartal (Entscheidung 533) mit vielen Fonds: 200 Fonds mit je 30 Beteiligungen, je Beteiligung Bewertungen und Kennzahlenabfragen zu
 * vier Stichtagen, je Fonds 20 Berichte. Gemessen wird die Serverzeit (Kopfzeile `Server-Timing`) von `GET /quarter`, einmal für alle Fonds und einmal
 * für eine Person mit Bereichen an der Hälfte der Fonds; 95. Perzentil unter 150 ms. Mit SKIP_PERF=1 überspringen. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const ADMIN = person("quartal-perf-admin", { globalVerwalter: true });
const HAELFTE = person("quartal-perf-haelfte");

const FONDS = 200;
const BETEILIGUNGEN = 30;
const GRENZE_P95_MS = 150;
const WIEDERHOLUNGEN = 20;

const holen = (pfad: string, als: Testperson) => t.requestApi(pfad, { als });

describe.skipIf(process.env.SKIP_PERF === "1")(`Quartal: ${FONDS} Fonds`, () => {
  beforeAll(async () => {
    await leeren(db);
    await db.execute(sql`
      INSERT INTO fonds (name, kurzname, vintage, zeichnungskapital)
      SELECT 'Messfonds ' || lpad(i::text, 3, '0'), 'MF' || i, 2020 + i % 6, 10000000.00 FROM generate_series(1, ${FONDS}) AS i`);
    await db.execute(sql`
      INSERT INTO organisation (name, art) SELECT 'Messfirma ' || lpad(i::text, 4, '0') || ' GmbH', 'unternehmen' FROM generate_series(1, ${FONDS * BETEILIGUNGEN}) AS i`);
    await db.execute(sql`
      INSERT INTO beteiligung (fonds_id, organisation_id, instrument, erstinvestment)
      SELECT f.id, o.id, 'offene_beteiligung', '2022-01-01'
      FROM (SELECT id, row_number() OVER (ORDER BY name) AS n FROM fonds) f
      JOIN (SELECT id, row_number() OVER (ORDER BY name) AS n FROM organisation) o ON (o.n - 1) / ${BETEILIGUNGEN} + 1 = f.n`);
    await db.execute(sql`
      INSERT INTO bewertung (beteiligung_id, stichtag, wert, methode, status, erstellt_von)
      SELECT b.id, (date '2025-09-30' + (q * interval '3 months'))::date + (CASE WHEN q % 2 = 1 THEN 1 ELSE 0 END), 1000000.00, 'sonstige', CASE WHEN q < 3 THEN 'freigegeben' ELSE 'entwurf' END::bewertung_status, 'jemand-anderes'
      FROM beteiligung b CROSS JOIN generate_series(0, 3) AS q`);
    await db.execute(sql`
      INSERT INTO kennzahl_abfrage (beteiligung_id, periode_beginn, periode_ende, faellig_am, status, token_hash, token_ablauf, erstellt_von)
      SELECT b.id, (e - interval '3 months' + interval '1 day')::date, e, (e + interval '30 days')::date, CASE WHEN e < date '2026-06-30' THEN 'bestaetigt' ELSE 'offen' END::kennzahl_abfrage_status,
        'perf-' || b.id || '-' || e, now() + interval '1 year', 'test'
      FROM beteiligung b CROSS JOIN unnest(ARRAY[date '2025-12-31', date '2026-03-31', date '2026-06-30', date '2026-09-30']) AS e`);
    await db.execute(sql`
      INSERT INTO bericht (fonds_id, stichtag, art, format, sprache, freigabestufen, erstellt_von)
      SELECT f.id, (date '2022-03-31' + (i * interval '3 months'))::date, 'fondsbericht', 'pdf', 'de', '[]'::jsonb, 'jemand-anderes'
      FROM fonds f CROSS JOIN generate_series(0, 19) AS i`);

    await db.execute(sql`DELETE FROM nutzergruppe`);
    await db.execute(sql`DELETE FROM rechterolle`);
    const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const bereiche = ["portfolio", "metrics", "reports", "regulatory_reporting"];
    const rolle = (await json(await anfrage("/permissions/roles", { name: "Messrolle", areas: bereiche }))).id as string;
    const haelfte = (await db.execute<{ id: string }>(sql`SELECT id FROM fonds ORDER BY name LIMIT ${FONDS / 2}`)).rows.map((z) => z.id);
    const antwort = await anfrage("/permissions/groups", {
      name: "Hälfte der Fonds", level: "viewer", fundsRestricted: true, areasPerFund: true, fundIds: haelfte,
      fundAreas: Object.fromEntries(haelfte.map((id) => [id, bereiche])), roleIds: [rolle], memberIds: [await legePersonAn(db, HAELFTE)],
    });
    expect(antwort.status).toBe(201);
    await legePersonAn(db, ADMIN);
    await db.execute(sql`ANALYZE`);
  }, 300_000);
  afterAll(async () => {
    await db.execute(sql`DELETE FROM nutzergruppe`);
    await db.execute(sql`DELETE FROM rechterolle`);
    await leeren(db);
    await pool.end();
  });

  const personen: [string, Testperson, number][] = [["alle Fonds", ADMIN, FONDS], ["Hälfte der Fonds", HAELFTE, FONDS / 2]];
  for (const [wer, als, anzahl] of personen) {
    it(`/quarter, ${wer}: 95. Perzentil unter ${GRENZE_P95_MS} ms`, async () => {
      const pfad = "/quarter?asOf=2026-09-30";
      const erste = await holen(pfad, als); // Aufwärmen
      expect(erste.status).toBe(200);
      const d = (await json(erste)) as { funds: unknown[]; total: { requests?: { open: number } } };
      expect(d.funds).toHaveLength(anzahl);
      expect(d.total.requests?.open).toBe(anzahl * BETEILIGUNGEN);
      const messung = await messeInRunden(
        async () => {
          const zeiten: number[] = [];
          for (let i = 0; i < WIEDERHOLUNGEN; i++) {
            const antwort = await holen(pfad, als);
            expect(antwort.status).toBe(200);
            zeiten.push(Number(/dur=([\d.]+)/.exec(antwort.headers.get("Server-Timing") ?? "")?.[1]));
          }
          return zeiten;
        },
        (zeiten) => perzentil(zeiten, 0.95),
        GRENZE_P95_MS,
      );
      console.log(`Quartal, ${wer}: Median ${median(messung.zeiten).toFixed(1)} ms, p95 ${messung.wert.toFixed(1)} ms (Lastfaktor ${messung.lastfaktor.toFixed(2)})`);
      expect(messung.wert, `p95 je Runde: ${messung.runden.join(", ")} ms`).toBeLessThan(messung.grenze);
    }, 60_000);
  }
});
