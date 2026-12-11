import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { median, messeInRunden, perzentil } from "./hilfen-leistung";

/**
 * Leistung der fondsübergreifenden Listen (Entscheidung 530) mit vielen Fonds: 200 Fonds mit je 30 Beteiligungen, acht Bewertungsstichtagen, vier
 * Kennzahlenabfragen je Beteiligung, 20 Berichten und acht Meldeläufen je Fonds. Gemessen wird die Serverzeit (Kopfzeile `Server-Timing`) der ersten
 * und einer späteren Seite, einmal für alle Fonds und einmal für eine Person mit Rechten an der Hälfte der Fonds; 95. Perzentil unter 150 ms.
 * Mit SKIP_PERF=1 überspringen. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const ADMIN = person("quer-perf-admin", { globalVerwalter: true });
const HAELFTE = person("quer-perf-haelfte");

const FONDS = 200;
const BETEILIGUNGEN = 30;
const GRENZE_P95_MS = 150;
const WIEDERHOLUNGEN = 20;

const holen = (pfad: string, als: Testperson) => t.requestApi(pfad, { als });

describe.skipIf(process.env.SKIP_PERF === "1")(`Fondsübergreifende Listen: ${FONDS} Fonds`, () => {
  /** Cursor der zweiten Seite je Liste und Person, beim Aufwärmen ermittelt. */
  const zweiteSeite = new Map<string, string>();

  beforeAll(async () => {
    await leeren(db);
    await db.execute(sql`TRUNCATE TABLE melde_datei, melde_freigabe, melde_wert, melde_lauf CASCADE`);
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
      INSERT INTO bewertung (beteiligung_id, stichtag, wert, methode, status)
      SELECT b.id, (date '2024-12-31' + (q * interval '3 months'))::date + 0, 1000000.00, 'sonstige', (CASE WHEN q >= 6 THEN 'entwurf' ELSE 'freigegeben' END)::bewertung_status
      FROM beteiligung b CROSS JOIN generate_series(0, 7) AS q`);
    await db.execute(sql`
      INSERT INTO kennzahl_abfrage (beteiligung_id, periode_beginn, periode_ende, faellig_am, status, token_hash, token_ablauf, erstellt_von)
      SELECT b.id, (date '2025-01-01' + (q * interval '3 months'))::date, (date '2025-01-01' + ((q + 1) * interval '3 months') - interval '1 day')::date,
             (date '2025-02-01' + ((q + 1) * interval '3 months'))::date, (CASE WHEN q = 3 THEN 'offen' ELSE 'bestaetigt' END)::kennzahl_abfrage_status,
             md5(b.id::text || q), now() + interval '30 days', 'test'
      FROM beteiligung b CROSS JOIN generate_series(0, 3) AS q`);
    await db.execute(sql`
      INSERT INTO bericht (fonds_id, stichtag, art, format, sprache, freigabestufen, erstellt_von)
      SELECT f.id, (date '2022-03-31' + (i * interval '3 months'))::date, 'fondsbericht', 'pdf', 'de', '[]'::jsonb, 'test'
      FROM fonds f CROSS JOIN generate_series(0, 19) AS i`);
    await db.execute(sql`
      INSERT INTO melde_lauf (fonds_id, definition_id, definition_schluessel, definition_version, definition, format, sprache, periode_art, periode_kennung,
                              periode_beginn, periode_ende, stand, freigabestufen, erstellt_von)
      SELECT f.id, d.id, d.schluessel, d.version, d.definition || '{"meta":{"bezeichnungDe":"Messmeldung","bezeichnungEn":"Test filing","herausgeber":"Testhaus"}}'::jsonb,
             d.format, 'de', d.rhythmus, (2024 + i / 4) || '-Q' || (i % 4 + 1), (date '2024-01-01' + (i * interval '3 months'))::date,
             (date '2024-01-01' + ((i + 1) * interval '3 months') - interval '1 day')::date, now(), '[]'::jsonb, 'test'
      FROM fonds f CROSS JOIN generate_series(0, 7) AS i CROSS JOIN (SELECT * FROM melde_definition ORDER BY schluessel LIMIT 1) d`);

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
    await db.execute(sql`ANALYZE`);
  }, 300_000);
  afterAll(async () => {
    await db.execute(sql`DELETE FROM nutzergruppe`);
    await db.execute(sql`DELETE FROM rechterolle`);
    await db.execute(sql`TRUNCATE TABLE melde_datei, melde_freigabe, melde_wert, melde_lauf CASCADE`);
    await leeren(db);
    await pool.end();
  });

  const listen: [string, string][] = [
    ["Bewertungen", "/valuations?limit=50"],
    ["Bewertungen mit offenen Entwürfen", "/valuations?limit=50&status=open"],
    ["Kennzahlenabfragen", "/metrics/metric-requests?limit=50"],
    ["Berichte", "/reports?limit=50"],
    ["Meldeläufe", "/reporting-runs?limit=50"],
  ];
  const personen: [string, Testperson][] = [["alle Fonds", ADMIN], ["Hälfte der Fonds", HAELFTE]];

  for (const [liste, pfad] of listen) {
    for (const [wer, als] of personen) {
      for (const seite of ["erste Seite", "dritte Seite"] as const) {
        it(`${liste}, ${wer}, ${seite}: 95. Perzentil unter ${GRENZE_P95_MS} ms`, async () => {
          const schluessel = `${pfad}|${wer}`;
          if (seite === "dritte Seite" && !zweiteSeite.has(schluessel)) {
            // Zwei Seiten weiterblättern; die dritte Seite muss es bei diesen Mengen geben.
            let cursor: string | null = null;
            for (let i = 0; i < 2; i++) {
              const d = await json(await holen(`${pfad}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, als));
              cursor = d.nextCursor;
              expect(cursor).toBeTruthy();
            }
            zweiteSeite.set(schluessel, cursor!);
          }
          const ziel = seite === "erste Seite" ? pfad : `${pfad}&cursor=${encodeURIComponent(zweiteSeite.get(schluessel)!)}`;
          const erste = await holen(ziel, als); // Aufwärmen
          expect(erste.status).toBe(200);
          expect((await json(erste)).data.length).toBe(50);
          const messung = await messeInRunden(
            async () => {
              const zeiten: number[] = [];
              for (let i = 0; i < WIEDERHOLUNGEN; i++) {
                const antwort = await holen(ziel, als);
                expect(antwort.status).toBe(200);
                zeiten.push(Number(/dur=([\d.]+)/.exec(antwort.headers.get("Server-Timing") ?? "")?.[1]));
              }
              return zeiten;
            },
            (zeiten) => perzentil(zeiten, 0.95),
            GRENZE_P95_MS,
          );
          console.log(`Fondsübergreifend ${liste}, ${wer}, ${seite}: Median ${median(messung.zeiten).toFixed(1)} ms, p95 ${messung.wert.toFixed(1)} ms (Lastfaktor ${messung.lastfaktor.toFixed(2)})`);
          expect(messung.wert, `p95 je Runde: ${messung.runden.join(", ")} ms`).toBeLessThan(messung.grenze);
        }, 60_000);
      }
    }
  }
});
