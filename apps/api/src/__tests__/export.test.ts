import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { externalFundingRound, organisation, providerSuggestion } from "@carraway/db";
import { parseCsv } from "@carraway/import";
import { erzeugeMappe, type Blattzeilen } from "@carraway/import";
import { beispielZeilen } from "@carraway/import/beispiel";
import type { Speicher } from "../berichte/speicher";
import { EXPORT_TABELLEN } from "../export/vollexport";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, person } from "./hilfen-auth";
import { leseZip } from "./hilfen-zip";

const { db, pool } = oeffneTestdb();
const berichtsdatei = Buffer.from("%PDF-1.7 Testbericht (erfunden)");
const speicher: Speicher = {
  schreibe: async () => undefined,
  lese: async (k) => {
    if (k.startsWith("berichte/")) return new Uint8Array(berichtsdatei);
    throw new Error("nicht gefunden");
  },
};
const t = erstelleTestApp(db, { speicher });
const ANNA = person("export-anna", { globalVerwalter: true });
const BERTA = person("export-berta", { globalVerwalter: true });

let zip: Map<string, Buffer>;
let rohgroesse = 0;
let bloecke = 0;

beforeAll(async () => {
  await leeren(db);
  const zeilen: Blattzeilen = beispielZeilen();
  const f = new FormData();
  f.append("datei", new File([new Uint8Array(await erzeugeMappe("de", zeilen))], "export.xlsx"));
  const lauf = await json(await t.request("/import/runs", { method: "POST", body: f, als: ANNA }));
  await t.request(`/import/runs/${lauf.id}/validate`, { method: "POST", als: ANNA });
  expect((await t.request(`/import/runs/${lauf.id}/apply`, { method: "POST", als: BERTA })).status).toBe(200);
  // ein freigegebener Bericht mit Datei, damit die Dateien im Export stehen
  const fonds = (await db.execute(sql`SELECT id FROM fonds ORDER BY kurzname LIMIT 1`)).rows[0] as { id: string };
  const hash = createHash("sha256").update(berichtsdatei).digest("hex");
  await db.execute(sql`
    INSERT INTO bericht (id, art, format, fonds_id, stichtag, sprache, status, freigabestufen, naechste_stufe, erstellt_von, datei_name, datei_schluessel, datei_sha256, datei_groesse)
    VALUES ('00000000-0000-4000-8000-0000000000e1', 'fondsbericht', 'pdf', ${fonds.id}, '2026-09-30', 'de', 'freigegeben', '["a","b"]'::jsonb, 2, 'test', 'b.pdf', ${`berichte/00000000-0000-4000-8000-0000000000e1/${hash}.pdf`}, ${hash}, ${berichtsdatei.length})`);

  // eine bestätigte Zuordnung (Bankumsatz zu Vorgang), damit die Tabelle im Export mit einer Zeile vorkommt
  await db.execute(sql`INSERT INTO vorgang_zuordnung (fonds_id, vorgang_id, quelle_art, quelle_schluessel, valuta, betrag, gruende, bestaetigt_von)
    SELECT b.fonds_id, v.id, 'bankumsatz', 'export-test-schluessel', '2026-01-15', 123.45, '["amount"]'::jsonb, 'test' FROM vorgang v JOIN beteiligung b ON b.id = v.beteiligung_id ORDER BY v.id LIMIT 1`);
  const [company] = await db.select({ organizationId: organisation.id }).from(organisation).orderBy(organisation.id).limit(1);
  const source = { ...company!, provider: "example", sourceUrl: "https://fixture.example/funding", retrievedAt: new Date() };
  await db.insert(providerSuggestion).values({ ...source, reference: "fixture", field: "sector", value: "Software" });
  await db.insert(externalFundingRound).values({ ...source, externalId: "fixture", roundType: "Seed", announcedOn: "2026-01-02", investors: [] });

  await db.transaction(async (tx) => {
    const { id: dokumentId } = (await tx.execute<{ id: string }>(sql`
      INSERT INTO dokument (sha256, dateiname, mime, groesse, gespeichert_unter, hochgeladen_von, vertraulich)
      VALUES (${hash}, 'vertrag.pdf', 'application/pdf', 1, 'dokumente/vertrag.pdf', 'test', true) RETURNING id`
    )).rows[0]!;
    const { id: auslesungId } = (await tx.execute<{ id: string }>(sql`
      INSERT INTO auslesung (dokument_id, art, status, angefordert_von, felder)
      VALUES (${dokumentId}, 'vertragsfristen', 'bestaetigt', 'test', '[{"zitat":"NICHT_EXPORTIERTE_AUSLESUNG"}]') RETURNING id`
    )).rows[0]!;
    const { id: beteiligungId, fonds_id: fondsId, organisation_id: organisationId } = (await tx.execute<{
      id: string; fonds_id: string; organisation_id: string;
    }>(sql`SELECT id, fonds_id, organisation_id FROM beteiligung ORDER BY id LIMIT 1`)).rows[0]!;
    await tx.execute(sql`
      INSERT INTO vertragsfrist (dokument_id, auslesung_id, schluessel, art, datum, bezeichnung, seite, zitat, organisation_id, beteiligung_id, bestaetigt_von)
      VALUES (${dokumentId}, ${auslesungId}, 'quellhash', 'wandlungsfrist', '2026-12-31', 'NICHT_EXPORTIERTE_BEZEICHNUNG', 4,
        'NICHT_EXPORTIERTES_ZITAT', ${organisationId}, ${beteiligungId}, 'test')`);
    await tx.execute(sql`
      INSERT INTO bericht_anforderung (beteiligung_id, art, periode_beginn, periode_ende, faellig_am, empfaenger_person_id, dokument_id, auslesung_id, status, erstellt_von)
      VALUES (${beteiligungId}, 'kpi_bericht', '2026-01-01', '2026-03-31', '2026-04-15',
        (SELECT id FROM person ORDER BY id LIMIT 1), ${dokumentId}, ${auslesungId}, 'eingegangen', 'test')`);
    await tx.execute(sql`
      WITH quelle AS (
        INSERT INTO ki_entwurf (art, schluessel, fonds_id, beteiligung_id, status, text, eingabe_hash, erstellt_von)
        VALUES ('berichtskommentar', 'nicht-freigegeben', ${fondsId}, ${beteiligungId}, 'verworfen', 'NICHT_EXPORTIERTER_ENTWURF', 'hash', 'test')
        RETURNING id
      )
      INSERT INTO ki_entwurf (art, schluessel, fonds_id, beteiligung_id, status, text, text_ki, belege, pruefung,
        eingabe_hash, bezug_id, quelle_entwurf_id, erstellt_von, freigegeben_von, freigegeben_am)
      SELECT 'uebersetzung', 'freigegeben', ${fondsId}, ${beteiligungId}, 'freigegeben', 'NICHT_EXPORTIERTER_TEXT',
        'NICHT_EXPORTIERTER_ROHTEXT', '[{"zitat":"NICHT_EXPORTIERTER_BELEG"}]', '{"quelle":"NICHT_EXPORTIERTE_PRUEFUNG"}',
        'hash', id, id, 'test', 'test', now() FROM quelle`);
    await tx.execute(sql`
      WITH d AS (
        INSERT INTO deal (organisation_id, fonds_id, titel) VALUES (${organisationId}, ${fondsId}, 'Exporttest') RETURNING id
      )
      INSERT INTO deal_draft (deal_id, fund_id, kind, status, sections, created_by, released_by, released_at)
      SELECT d.id, ${fondsId}, 'memo', s.status, '[{"text":"NICHT_EXPORTIERTES_MEMO"}]', 'test', s.released_by, s.released_at
      FROM d
      CROSS JOIN (VALUES ('released', 'test', now()), ('draft', NULL, NULL)) s(status, released_by, released_at)`);
    await tx.execute(sql`INSERT INTO fund_criteria (fund_id, focus, changed_by) VALUES (${fondsId}, '["Software"]', 'test')`);
    await tx.execute(sql`
      INSERT INTO early_warning_rule (fund_id, investment_id, kind, metric_key, direction, threshold, label, changed_by)
      VALUES (${fondsId}, ${beteiligungId}, 'covenant', 'runway', 'min', 6, 'NICHT_EXPORTIERTES_REGELLABEL', 'test')`);
    await tx.execute(sql`
      INSERT INTO bericht_ki_freigabe (bericht_id, funktion, empfaenger, freigegeben_von)
      VALUES ('00000000-0000-4000-8000-0000000000e1', 'portal_questions', 'example|eu|test', 'test')`);
    await tx.execute(sql`
      INSERT INTO kalender_token (benutzer_id, token_hash)
      SELECT id, 'NICHT_EXPORTIERTER_TOKENHASH' FROM benutzer ORDER BY id LIMIT 1`);
  });

  const antwort = await t.request("/export?format=zip", { als: ANNA });
  expect(antwort.status).toBe(200);
  expect(antwort.headers.get("content-type")).toBe("application/zip");
  const leser = antwort.body!.getReader();
  const stuecke: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    stuecke.push(value);
    bloecke++;
  }
  const gesamt = Buffer.concat(stuecke);
  rohgroesse = gesamt.length;
  zip = leseZip(gesamt);
  // Archiv für den echten Entpacker
  const ordner = mkdtempSync(join(tmpdir(), "carraway-export-"));
  const datei = join(ordner, "export.zip");
  writeFileSync(datei, gesamt);
  try {
    execFileSync("unzip", ["-tq", datei], { stdio: "pipe" });
  } catch (fehler) {
    if ((fehler as NodeJS.ErrnoException).code !== "ENOENT") throw fehler;
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

const manifest = () => JSON.parse(zip.get("manifest.json")!.toString("utf8")) as {
  schemaversion: number;
  exportiertAm: string;
  tabellen: Record<string, number>;
  dateien: { pfad: string; bytes: number; sha256: string; zeilen?: number }[];
};

describe("Vollexport", () => {
  it("Archiv enthält je Tabelle eine CSV, Berichtsdateien, Schema, Rechenregeln, README und Manifest; es kommt gestreamt an", () => {
    for (const name of ["beteiligung_kennzahl_auswahl", "beteiligung_kennzahl_schwellen", "budget_fassung"]) expect(zip.has(`tabellen/${name}.csv`)).toBe(true);
    for (const tabelle of EXPORT_TABELLEN) expect(zip.has(`tabellen/${tabelle.name}.csv`), tabelle.name).toBe(true);
    for (const name of ["schema.json", "rechenregeln.md", "README.md", "manifest.json"]) expect(zip.has(name), name).toBe(true);
    expect([...zip.keys()].filter((k) => k.startsWith("berichte/"))).toHaveLength(1);
    expect(bloecke).toBeGreaterThan(1);
    expect(rohgroesse).toBeGreaterThan(1000);
  });

  it("enthält Anbietervorschläge und externe Finanzierungsrunden aus dem gemeinsamen Schema", () => {
    for (const name of ["provider_suggestion", "external_funding_round"]) {
      expect(zip.has(`tabellen/${name}.csv`), name).toBe(true);
      expect(manifest().tabellen[name]).toBe(1);
      expect(zip.get(`tabellen/${name}.csv`)!.toString()).toContain("https://fixture.example/funding");
    }
  });

  it("enthält die bestätigten Zuordnungen von Bankumsätzen und Belegen mit Manifesteintrag", () => {
    expect(zip.has("tabellen/vorgang_zuordnung.csv")).toBe(true);
    expect(manifest().tabellen.vorgang_zuordnung).toBe(1);
    const csv = zip.get("tabellen/vorgang_zuordnung.csv")!.toString("utf8");
    expect(csv.split("\n")[0]).toContain("quelle_schluessel");
    expect(csv).toContain("export-test-schluessel");
  });

  it("exportiert fachliche Erweiterungsdaten mit auflösbaren Schlüsseln und ohne Quelltext oder Zugangsdaten", () => {
    const csv = (tabelle: string) => parseCsv(zip.get(`tabellen/${tabelle}.csv`)!.toString("utf8"), ",");
    const schema = JSON.parse(zip.get("schema.json")!.toString("utf8")) as { tabellen: Record<string, { ordnung: string[] }> };
    const tabellen: { name: string; werte: Record<string, string>; referenzen: Record<string, string> }[] = [
      { name: "vertragsfrist", werte: { datum: "2026-12-31", seite: "4" }, referenzen: { dokument_id: "dokument", beteiligung_id: "beteiligung", organisation_id: "organisation" } },
      { name: "bericht_anforderung", werte: { status: "eingegangen", faellig_am: "2026-04-15" }, referenzen: { dokument_id: "dokument", beteiligung_id: "beteiligung", empfaenger_person_id: "person" } },
      { name: "ki_entwurf", werte: { art: "uebersetzung", status: "freigegeben" }, referenzen: { fonds_id: "fonds", beteiligung_id: "beteiligung" } },
      { name: "deal_draft", werte: { status: "released" }, referenzen: { fund_id: "fonds", deal_id: "deal" } },
      { name: "fund_criteria", werte: { focus: '["Software"]' }, referenzen: { fund_id: "fonds" } },
      { name: "early_warning_rule", werte: { kind: "covenant", threshold: "6.000000" }, referenzen: { fund_id: "fonds", investment_id: "beteiligung" } },
      { name: "bericht_ki_freigabe", werte: { empfaenger: "example|eu|test" }, referenzen: { bericht_id: "bericht" } },
    ];
    for (const { name, werte, referenzen } of tabellen) {
      const [kopf, zeile] = csv(name);
      expect(manifest().tabellen[name], name).toBe(1);
      expect(manifest().dateien).toContainEqual(expect.objectContaining({ pfad: `tabellen/${name}.csv`, zeilen: 1 }));
      const schluessel = name === "fund_criteria" ? "fund_id" : "id";
      expect(schema.tabellen[name]?.ordnung).toEqual([schluessel]);
      expect(zeile?.[kopf!.indexOf(schluessel)]).toMatch(/^[a-f0-9-]{36}$/);
      expect(kopf!.join(",")).not.toMatch(/\b(auslesung_id|bezug_id|quelle_entwurf_id|zitat|bezeichnung|text|text_ki|belege|pruefung|sections|calculations|inputs|label)\b|hash|token|password|secret|api_key/);
      for (const [spalte, wert] of Object.entries(werte)) expect(zeile?.[kopf!.indexOf(spalte)]).toBe(wert);
      for (const [spalte, ziel] of Object.entries(referenzen)) {
        const [zielkopf, ...zielzeilen] = csv(ziel);
        const id = zeile?.[kopf!.indexOf(spalte)];
        expect(zielzeilen.map((z) => z[zielkopf!.indexOf("id")]), `${name}.${spalte}`).toContain(id);
      }
    }
    for (const name of ["auslesung", "dokument_seite", "board_proposal", "board_resolution", "postfach_verbindung", "oauth_zustand", "kalender_token", "mail_auftrag"]) {
      expect(zip.has(`tabellen/${name}.csv`), name).toBe(false);
      expect(manifest().tabellen).not.toHaveProperty(name);
    }
    for (const inhalt of zip.values()) expect(inhalt.toString("utf8")).not.toMatch(/NICHT_EXPORTIERT/);
  });

  it("Manifest: Schemaversion, Zeitpunkt, Zeilenzahlen gegen die Datenbank, SHA-256 gegen den Inhalt", async () => {
    const m = manifest();
    expect(m.schemaversion).toBe(1);
    expect(new Date(m.exportiertAm).getTime()).toBeGreaterThan(Date.now() - 60_000);
    for (const tabelle of EXPORT_TABELLEN) {
      const filter = tabelle.freigabestatus ? sql`WHERE status = ${tabelle.freigabestatus}` : sql.empty();
      const { n } = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${sql.identifier(tabelle.name)} ${filter}`)).rows[0]!;
      const csv = zip.get(`tabellen/${tabelle.name}.csv`)!.toString("utf8");
      const zeilen = parseCsv(csv, ",").filter((z) => z.length > 0 && !(z.length === 1 && z[0] === "")).length - 1;
      // Die `gelesen`-Zeile des Exports ist vor dem Lesen festgeschrieben und steht im Export.
      const erwartet = n;
      expect(m.tabellen[tabelle.name], tabelle.name).toBe(erwartet);
      expect(zeilen, tabelle.name).toBe(erwartet);
    }
    for (const d of m.dateien) {
      const inhalt = zip.get(d.pfad)!;
      expect(createHash("sha256").update(inhalt).digest("hex"), d.pfad).toBe(d.sha256);
      expect(inhalt.length, d.pfad).toBe(d.bytes);
    }
    expect(m.dateien.some((d) => d.pfad === "manifest.json")).toBe(false);
    expect(m.tabellen.vorgang).toBeGreaterThan(30);
  });

  it("Werte stehen exakt: Beträge als Dezimalzahl, Datum als Text, Kopfzeile mit Spaltennamen, Schema dokumentiert die Spalten", () => {
    const zeilen = parseCsv(zip.get("tabellen/vorgang.csv")!.toString("utf8"), ",");
    const kopf = zeilen[0]!;
    expect([...kopf].sort()).toEqual(["art", "beglichen_vorgang_id", "beteiligung_id", "betrag", "bemerkung", "betrag_lokal", "erfasst_am", "felder", "id", "instrument_id", "kapitalisiert", "kurs", "kurs_id", "storniert_vorgang_id", "tranche_id", "valuta", "darlehensverkauf_id", "verzicht_id", "zinsverzicht_bis"].sort());
    const erste = zeilen[1]!;
    expect(erste[kopf.indexOf("betrag")]).toMatch(/^-?\d+\.\d{2}$/);
    expect(erste[kopf.indexOf("valuta")]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const schema = JSON.parse(zip.get("schema.json")!.toString("utf8")) as { tabellen: Record<string, { ordnung: string[]; spalten: { name: string; typ: string; nullbar: boolean }[] }> };
    expect(schema.tabellen.vorgang!.spalten.find((s) => s.name === "betrag")).toMatchObject({ typ: "numeric", nullbar: false });
  });

  it("Rechenregeln: Zinsmethoden aus dem Rechenkern, Kennzahlen, Verweise auf Entscheidungen", () => {
    const text = zip.get("rechenregeln.md")!.toString("utf8");
    for (const m of ["30E/360", "act/360", "act/365", "act/act"]) expect(text).toContain(m);
    for (const k of ["TVPI", "DPI", "RVPI", "IRR", "Buchwert", "Entscheidung 66"]) expect(text).toContain(k);
  });

  it("keine Geheimnisse: keine Konten-, Sitzungs- oder Faktor-Tabellen, keine Hashes in Benutzern und Schlüsseln, keine Importdatei", () => {
    for (const verboten of ["konto", "sitzung", "zwei_faktor", "verifizierung", "anmeldeversuch", "idempotenz_schluessel", "kennzahl_snapshot"]) expect(zip.has(`tabellen/${verboten}.csv`), verboten).toBe(false);
    expect(zip.get("tabellen/benutzer.csv")!.toString("utf8").split("\n")[0]).not.toMatch(/password|secret|image/);
    expect(zip.get("tabellen/api_schluessel.csv")!.toString("utf8").split("\n")[0]).not.toContain("hash");
    expect(zip.get("tabellen/import_lauf.csv")!.toString("utf8").split("\n")[0]).not.toContain("datei,");
  });

  it("Berichtsdatei unverändert im Archiv", () => {
    const pfad = [...zip.keys()].find((k) => k.startsWith("berichte/"))!;
    expect(zip.get(pfad)!.equals(berichtsdatei)).toBe(true);
  });

  it("der Abruf steht als `gelesen` im Änderungsprotokoll; nur globale Verwalter und nur Anmeldung dürfen", async () => {
    const n = ((await db.execute(sql`SELECT count(*)::int AS n FROM aenderung WHERE aktion = 'gelesen' AND tabelle = 'export'`)).rows[0] as { n: number }).n;
    expect(n).toBe(1);
    const bearbeiter = person("export-bea", { rollen: { [((await db.execute(sql`SELECT id FROM fonds ORDER BY id LIMIT 1`)).rows[0] as { id: string }).id]: "verwalter" } });
    expect((await t.request("/export", { als: bearbeiter })).status).toBe(403);
    expect((await t.request("/export", { als: null })).status).toBe(401);
    expect((await t.request("/export?format=tar", { als: ANNA })).status).toBe(400);
  });
});
