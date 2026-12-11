import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { median, messeInRunden, perzentil } from "./hilfen-leistung";

/**
 * Leistung von Heute (Entscheidung 531) mit vielen Fonds: 200 Fonds mit je 30 Beteiligungen und zwei offenen Bewertungsstichtagen, 20 Berichten im
 * Entwurf mit einer Freigabestufe, acht Belegen und vier Kapitalbuchungsentwürfen je Fonds, 300 offenen Deals und 200 Wiedervorlagen. Gemessen wird die
 * Serverzeit (Kopfzeile `Server-Timing`) von `GET /today` und `GET /today/count`, einmal für alle Fonds und einmal für eine Person mit Freigaberecht an
 * der Hälfte der Fonds; 95. Perzentil unter 150 ms. Mit SKIP_PERF=1 überspringen. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const ADMIN = person("heute-perf-admin", { globalVerwalter: true });
const HAELFTE = person("heute-perf-haelfte");

const FONDS = 200;
const BETEILIGUNGEN = 30;
const GRENZE_P95_MS = 150;
const WIEDERHOLUNGEN = 20;

const holen = (pfad: string, als: Testperson) => t.requestApi(pfad, { als });

describe.skipIf(process.env.SKIP_PERF === "1")(`Heute: ${FONDS} Fonds`, () => {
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
      SELECT b.id, (date '2025-12-31' + (q * interval '3 months'))::date, 1000000.00, 'sonstige', 'entwurf', 'jemand-anderes'
      FROM beteiligung b CROSS JOIN generate_series(0, 1) AS q`);
    await db.execute(sql`
      INSERT INTO bericht (fonds_id, stichtag, art, format, sprache, freigabestufen, erstellt_von)
      SELECT f.id, (date '2022-03-31' + (i * interval '3 months'))::date, 'fondsbericht', 'pdf', 'de', '["Freigabe"]'::jsonb, 'jemand-anderes'
      FROM fonds f CROSS JOIN generate_series(0, 19) AS i`);
    await db.execute(sql`
      INSERT INTO kapitalbuchung_entwurf (fonds_id, art, eingabe, valuta, betrag, pruefwerte, erstellt_von)
      SELECT f.id, 'fondsbewegung', '{}'::jsonb, (date '2026-01-01' + i)::date, 1000.00, '{"valuta":"2026-01-01","betrag":"1000.00","aufteilung":[]}'::jsonb, 'jemand-anderes'
      FROM fonds f CROSS JOIN generate_series(0, 3) AS i`);
    await db.execute(sql`
      INSERT INTO deal (organisation_id, fonds_id, titel)
      SELECT o.id, (SELECT id FROM fonds ORDER BY name LIMIT 1), 'Messdeal ' || o.name FROM (SELECT id, name FROM organisation ORDER BY name LIMIT 300) o`);

    await db.execute(sql`DELETE FROM nutzergruppe`);
    await db.execute(sql`DELETE FROM rechterolle`);
    const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const bereiche = ["portfolio", "finance", "reports", "regulatory_reporting", "dealflow", "contacts"];
    const rolle = (await json(await anfrage("/permissions/roles", { name: "Messrolle", areas: bereiche }))).id as string;
    const haelfte = (await db.execute<{ id: string }>(sql`SELECT id FROM fonds ORDER BY name LIMIT ${FONDS / 2}`)).rows.map((z) => z.id);
    const haelfteId = await legePersonAn(db, HAELFTE);
    const antwort = await anfrage("/permissions/groups", {
      name: "Hälfte der Fonds", level: "approver", fundsRestricted: true, areasPerFund: true, fundIds: haelfte,
      fundAreas: Object.fromEntries(haelfte.map((id) => [id, bereiche])), roleIds: [rolle], memberIds: [haelfteId],
    });
    expect(antwort.status).toBe(201);
    await db.execute(sql`
      INSERT INTO aktivitaet (art, datum, titel, organisation_id, wiedervorlage, zustaendig)
      SELECT 'notiz', current_date - 3, 'Messnotiz', o.id, current_date - (o.n % 5)::int, ${haelfteId}
      FROM (SELECT id, row_number() OVER (ORDER BY name) AS n FROM organisation) o WHERE o.n <= 200`);
    await legePersonAn(db, ADMIN);
    await db.execute(sql`ANALYZE`);
  }, 300_000);
  afterAll(async () => {
    await db.execute(sql`DELETE FROM nutzergruppe`);
    await db.execute(sql`DELETE FROM rechterolle`);
    await leeren(db);
    await pool.end();
  });

  const personen: [string, Testperson][] = [["alle Fonds", ADMIN], ["Hälfte der Fonds", HAELFTE]];
  for (const pfad of ["/today", "/today/count"]) {
    for (const [wer, als] of personen) {
      it(`${pfad}, ${wer}: 95. Perzentil unter ${GRENZE_P95_MS} ms`, async () => {
        const erste = await holen(pfad, als); // Aufwärmen
        expect(erste.status).toBe(200);
        expect((await json(erste)).count).toBeGreaterThan(0);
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
        console.log(`Heute ${pfad}, ${wer}: Median ${median(messung.zeiten).toFixed(1)} ms, p95 ${messung.wert.toFixed(1)} ms (Lastfaktor ${messung.lastfaktor.toFixed(2)})`);
        expect(messung.wert, `p95 je Runde: ${messung.runden.join(", ")} ms`).toBeLessThan(messung.grenze);
      }, 60_000);
    }
  }
});
