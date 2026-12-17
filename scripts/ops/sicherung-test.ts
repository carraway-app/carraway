/**
 * Aufruf: pnpm ops:sicherung-test (CI und lokal, mit age und den PostgreSQL-Clients).
 * Sichert eine Datenbank mit erfundenen Daten und alle Dateiarten über die Betriebsskripte.
 * Prüft die Rücksicherung eines verschlüsselten sowie eines alten unverschlüsselten Stands.
 * Die Test-Datenbank bleibt unberührt. Der Test legt zwei eigene Datenbanken neben ihr an
 * und löscht sie wieder. PG_DUMP und PG_RESTORE können den Client aus dem PATH ersetzen.
 * BACKUP_TEST_S3_ENDPOINT ergänzt einen Restore über einen lokalen S3-Emulator (siehe Betriebsanleitung).
 */
import { execFile } from "node:child_process";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { aenderung, dokument, erstelleDb } from "@carraway/db";
import { erzeugeDemodaten, schreibeDemodaten } from "@carraway/db/demo";
import { testDatenbankUrl } from "../../packages/db/src/schutz";
import { migriere } from "../../packages/db/scripts/migrate";
import { DATEI_ARTEN, findeUnbekannteDateispalten, pruefeDateien } from "./dateiablage";
import { abbilden, legeDateienAn } from "./sicherungs-helfer";

const ausfuehren = promisify(execFile);

// Ausdrücklich gesetzt und mit `test` im Namen (Schutz vor der falschen Datenbank).
const testUrl = new URL(testDatenbankUrl(process.env, "ops:sicherung-test"));
const superuserUrl = new URL(process.env.DATABASE_URL_SUPERUSER ?? "postgres://localhost:5432/postgres");
const deploy = fileURLToPath(new URL("../../deploy/", import.meta.url));

const basisName = decodeURIComponent(testUrl.pathname.slice(1));
if (!/^carraway_[a-z0-9_]+$/.test(basisName)) throw new Error(`Datenbank "${basisName}" abgelehnt: Name muss mit carraway_ beginnen.`);
const quelleName = `${basisName.slice(0, 60)}_sq`;
const zielName = `${basisName.slice(0, 60)}_sz`;
const eigentuemer = decodeURIComponent(testUrl.username);

const urlFuer = (basis: URL, name: string, mitTestRolle = false) => {
  const u = new URL(basis.toString());
  u.pathname = `/${name}`;
  if (mitTestRolle) {
    u.username = testUrl.username;
    u.password = testUrl.password;
  }
  return u.toString();
};
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
/** Erfundene Datei für den Test der Dateiablage (nur Kennzeichen eines PDF, kein lesbarer Inhalt). */
const TESTDATEI = Buffer.from("%PDF-1.4\n% Beispiel fuer den Wiederherstellungstest\n%%EOF\n", "latin1");
/** Tabellen, die nach dem Befüllen Zeilen haben müssen, sonst wäre der Vergleich leer. */
const MUSS_GEFUELLT_SEIN = [...new Set(["dokument", "fonds", "beteiligung", "vorgang", "bewertung", "organisation", "person", "deal", "aenderung", ...DATEI_ARTEN.map((a) => a.tabelle)])];

async function datenbankNeu(admin: pg.Client, name: string) {
  await admin.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${quote(name)} OWNER ${quote(eigentuemer)}`);
}

const admin = new pg.Client({ connectionString: superuserUrl.toString() });
await admin.connect();
const arbeitsverzeichnis = await mkdtemp(join(tmpdir(), "carraway-sicherungstest-"));
const speicherQuelle = join(arbeitsverzeichnis, "speicher");
const speicherZiel = join(arbeitsverzeichnis, "speicher-zurueck");
const dateiHash = sha256(TESTDATEI);
const dateiSchluessel = `dokumente/${dateiHash.slice(0, 2)}/${dateiHash}`;
let fehler: unknown;
try {
  console.log(`Quelle ${quelleName} anlegen, migrieren und mit Demo-Daten füllen ...`);
  await datenbankNeu(admin, quelleName);
  const quelleUrl = urlFuer(testUrl, quelleName);
  await migriere(quelleUrl);
  const { db, pool } = erstelleDb(quelleUrl);
  try {
    await schreibeDemodaten(db, erzeugeDemodaten({ seed: 1 }));
    // Die Demo-Daten schreiben kein Änderungsprotokoll; zwei Zeilen genügen, damit auch diese Tabelle (mit JSON-Spalten) mitgeprüft wird.
    await db.insert(aenderung).values([
      { akteur: "system", aktion: "anlegen", tabelle: "fonds", datensatzId: "00000000-0000-0000-0000-000000000001", vorher: null, nachher: { name: "Beispiel" } },
      { akteur: "system", aktion: "aendern", tabelle: "fonds", datensatzId: "00000000-0000-0000-0000-000000000001", vorher: { name: "Beispiel" }, nachher: { name: "Beispiel 2" } },
    ]);
    // Dokument mit Datei in der Dateiablage (Schlüssel wie `dokumentSchluessel` der API)
    await mkdir(join(speicherQuelle, "dokumente", dateiHash.slice(0, 2)), { recursive: true });
    await writeFile(join(speicherQuelle, dateiSchluessel), TESTDATEI);
    await db.insert(dokument).values({ sha256: dateiHash, dateiname: "beispiel.pdf", mime: "application/pdf", groesse: TESTDATEI.length, gespeichertUnter: dateiSchluessel, hochgeladenVon: "system" });
    await legeDateienAn(quelleUrl, speicherQuelle);
  } finally {
    await pool.end();
  }

  const backupDir = join(arbeitsverzeichnis, "sicherungen");
  const schluessel = join(arbeitsverzeichnis, "identity.agekey");
  const fremderSchluessel = join(arbeitsverzeichnis, "andere-identity.agekey");
  await ausfuehren("age-keygen", ["-o", schluessel]);
  await ausfuehren("age-keygen", ["-o", fremderSchluessel]);
  const { stdout: empfaenger } = await ausfuehren("age-keygen", ["-y", schluessel]);
  const sicherungsUmgebung = {
    ...process.env,
    DATABASE_URL_BACKUP: quelleUrl,
    STORAGE_DIR: speicherQuelle,
    BACKUP_DIR: backupDir,
    BACKUP_RETENTION_DAYS: "0",
    BACKUP_ENCRYPTION: "on",
    BACKUP_AGE_RECIPIENT: "",
  };
  const sichern = (zusatz: Record<string, string>) =>
    ausfuehren("bash", [join(deploy, "sicherung.sh"), "--direkt"], { env: { ...sicherungsUmgebung, ...zusatz } });

  await assert.rejects(sichern({}), { stderr: /BACKUP_AGE_RECIPIENT is missing/ });
  await assert.rejects(readdir(backupDir), { code: "ENOENT" });
  await sichern({ BACKUP_AGE_RECIPIENT: empfaenger.trim() });
  await sichern({ BACKUP_AGE_RECIPIENT: empfaenger.trim() });
  const verschluesselt = await readdir(backupDir);
  assert.equal(verschluesselt.length, 2);
  for (const ordner of verschluesselt) {
    const pfad = join(backupDir, ordner);
    assert.deepEqual((await readdir(pfad)).sort(), ["INFO.txt", "SHA256SUMS", "datenbank.dump.age", "speicher.tar.gz.age"]);
    for (const name of ["datenbank.dump.age", "speicher.tar.gz.age"]) {
      await assert.rejects(ausfuehren("age", ["--decrypt", "--identity", fremderSchluessel, join(pfad, name)]), { stderr: /no identity matched/ });
    }
  }

  const ohne = await sichern({ BACKUP_ENCRYPTION: "off" });
  assert.match(ohne.stderr, /WARNING.*unencrypted/);
  const alt = (await readdir(backupDir)).find((ordner) => !verschluesselt.includes(ordner));
  assert.ok(alt, "Unverschlüsselte Sicherung fehlt");

  let extern: { ordner: string; start: number; stoerung: Date; stand: string } | undefined;
  if (process.env.BACKUP_TEST_S3_ENDPOINT) {
    const endpoint = new URL(process.env.BACKUP_TEST_S3_ENDPOINT);
    if (endpoint.hostname !== "127.0.0.1" || !["http:", "https:"].includes(endpoint.protocol)) {
      throw new Error("BACKUP_TEST_S3_ENDPOINT muss auf einen lokalen S3-Emulator unter 127.0.0.1 zeigen.");
    }
    const konfiguration = join(arbeitsverzeichnis, "probe.env");
    const configTar = join(arbeitsverzeichnis, "probe.tar");
    const probeConfig = "APP_VARIANT=synthetisch\n";
    await writeFile(konfiguration, probeConfig);
    await ausfuehren("tar", ["-cf", configTar, "-C", arbeitsverzeichnis, "probe.env"]);
    const externEnv = {
      ...sicherungsUmgebung,
      BACKUP_AGE_RECIPIENT: empfaenger.trim(),
      BACKUP_CONFIG_FILE: configTar,
      BACKUP_S3_ENDPOINT: endpoint.href,
      BACKUP_S3_REGION: "us-east-1",
      BACKUP_S3_BUCKET: "carraway-synthetic-backup-probe",
      BACKUP_S3_PREFIX: `probe-${randomUUID()}`,
      AWS_ACCESS_KEY_ID: "synthetic-access",
      AWS_SECRET_ACCESS_KEY: "synthetic-secret",
      AWS_SESSION_TOKEN: undefined,
      AWS_PROFILE: undefined,
      AWS_DEFAULT_PROFILE: undefined,
      AWS_CONFIG_FILE: "/dev/null",
      AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
    };
    const externAusfuehren = (args: string[], zusatz: Record<string, string> = {}) =>
      ausfuehren("python3", [join(deploy, "externe-sicherung.py"), ...args], { env: { ...externEnv, ...zusatz } });
    await assert.rejects(externAusfuehren(["stand"]), { stderr: /No successful external backup/ });
    const { stdout: gesichert } = await externAusfuehren(["sichern", "--direkt"]);
    const stand = JSON.parse(gesichert) as { backup_id: string; snapshot_utc: string };
    assert.deepEqual(JSON.parse((await externAusfuehren(["stand"])).stdout), stand);
    const start = performance.now();
    const stoerung = new Date();
    const ordner = "extern-zurueck";
    const ablage = join(backupDir, ordner);
    await externAusfuehren(["holen", stand.backup_id, ablage], { BACKUP_AGE_IDENTITY: schluessel });
    const { stdout: entpackt } = await ausfuehren("tar", ["-xOf", join(ablage, "konfiguration.tar"), "probe.env"]);
    assert.equal(entpackt, probeConfig);
    extern = { ordner, start, stoerung, stand: gesichert.trim() };
  }

  for (const ordner of [...(extern ? [extern.ordner] : []), verschluesselt[0]!, alt]) {
    const externeProbe = extern && extern.ordner === ordner ? extern : undefined;
    const start = externeProbe?.start ?? performance.now();
    await datenbankNeu(admin, zielName);
    const zielUrl = urlFuer(testUrl, zielName);
    const wiederherstellung = await ausfuehren("bash", [join(deploy, "wiederherstellung.sh"), join(backupDir, ordner), "--direkt", "--yes"], {
      env: {
        ...process.env,
        DATABASE_URL_RESTORE: zielUrl,
        OWNER_ROLE: eigentuemer,
        STORAGE_DIR: speicherZiel,
        BACKUP_AGE_IDENTITY: ordner === alt ? "" : schluessel,
      },
    });
    if (ordner === alt) assert.match(wiederherstellung.stderr, /WARNING.*unencrypted/);
    console.log(`Leere Zieldatenbank und Wiederherstellung (${ordner === alt ? "Altformat" : externeProbe ? "extern" : "age"}): ${((performance.now() - start) / 1000).toFixed(2)} s`);

    console.log("Vergleich ...");
    const [vorher, nachher] = await Promise.all([abbilden(quelleUrl), abbilden(urlFuer(testUrl, zielName))]);
    const probleme: string[] = [];
    for (const name of MUSS_GEFUELLT_SEIN) {
      if ((vorher.tabellen.get(`public.${name}`)?.zeilen ?? 0) === 0) probleme.push(`Tabelle ${name} ist in der Quelle leer, der Vergleich wäre aussagelos`);
    }
    if (vorher.tabellen.size < 20) probleme.push(`nur ${vorher.tabellen.size} Tabellen gefunden, erwartet mindestens 20`);
    if (vorher.migrationen === 0) probleme.push("Migrationsjournal der Quelle ist leer");
    for (const [name, a] of vorher.tabellen) {
      const b = nachher.tabellen.get(name);
      if (!b) probleme.push(`${name}: fehlt im Ziel`);
      else if (a.zeilen !== b.zeilen) probleme.push(`${name}: ${a.zeilen} Zeilen in der Quelle, ${b.zeilen} im Ziel`);
      else if (a.pruefsumme !== b.pruefsumme) probleme.push(`${name}: Prüfsumme weicht ab`);
    }
    for (const name of nachher.tabellen.keys()) if (!vorher.tabellen.has(name)) probleme.push(`${name}: nur im Ziel vorhanden`);
    if (vorher.schema !== nachher.schema) probleme.push("Spalten der Tabellen weichen ab");
    if (vorher.trigger !== nachher.trigger) probleme.push(`Trigger: ${vorher.trigger} in der Quelle, ${nachher.trigger} im Ziel`);
    if (vorher.migrationen !== nachher.migrationen) probleme.push(`Migrationsjournal: ${vorher.migrationen} gegen ${nachher.migrationen} Einträge`);

    // Jede wiederhergestellte Zeile mit einer Datei (alle Dateiarten) hat ihre Datei, und die Datei hat den gespeicherten SHA-256.
    const zielClient = new pg.Client({ connectionString: urlFuer(testUrl, zielName) });
    await zielClient.connect();
    try {
      const unbekannt = await findeUnbekannteDateispalten(zielClient);
      if (unbekannt.length > 0) probleme.push(`Dateispalten ohne Eintrag in scripts/ops/dateiablage.ts: ${unbekannt.join(", ")}`);
      const { geprueft, probleme: dateiProbleme } = await pruefeDateien(zielClient, speicherZiel);
      probleme.push(...dateiProbleme);
      for (const art of DATEI_ARTEN) if ((geprueft.get(art.bezeichnung) ?? 0) === 0) probleme.push(`${art.bezeichnung}: keine Datei im Test, die Prüfung wäre aussagelos`);
      console.log(`  Dateien: ${[...geprueft].map(([art, n]) => `${art} ${n}`).join(", ")}`);

      // Gegenprobe: Eine beschädigte Datei in der Dateiablage muss auffallen, sonst prüft der Vergleich nichts.
      const { rows: eine } = await zielClient.query<{ schluessel: string }>("SELECT datei_schluessel AS schluessel FROM beleg WHERE datei_schluessel IS NOT NULL LIMIT 1");
      const beschaedigt = join(speicherZiel, eine[0]!.schluessel);
      const original = await readFile(beschaedigt);
      await writeFile(beschaedigt, Buffer.concat([original, Buffer.from("x")]));
      if ((await pruefeDateien(zielClient, speicherZiel)).probleme.length === 0) probleme.push("Gegenprobe: eine veränderte Datei wurde nicht erkannt");
      await writeFile(beschaedigt, original);
    } finally {
      await zielClient.end();
    }

    const gesamt = [...vorher.tabellen.values()].reduce((s, t) => s + t.zeilen, 0);
    const wichtig = MUSS_GEFUELLT_SEIN.map((n) => `${n} ${vorher.tabellen.get(`public.${n}`)?.zeilen ?? 0}`).join(", ");
    console.log(`  ${vorher.tabellen.size} Tabellen, ${gesamt} Zeilen, ${vorher.trigger} Trigger, ${vorher.migrationen} Migrationen (${wichtig})`);
    if (probleme.length > 0) throw new Error(`Wiederherstellungstest fehlgeschlagen:\n- ${probleme.join("\n- ")}`);
    console.log("Wiederherstellungstest bestanden: Zeilenzahlen und Prüfsummen aller Tabellen und die Dateien aller Dateiarten der Dateiablage stimmen überein.");
    if (externeProbe) {
      console.log(`Externer Stand: ${externeProbe.stand}`);
      console.log(`Simulierte Störung und Start (UTC): ${externeProbe.stoerung.toISOString()}`);
      console.log(`Externe Wiederherstellung einschließlich Prüfungen: ${((performance.now() - start) / 1000).toFixed(2)} s`);
    }
  }
} catch (e) {
  fehler = e;
} finally {
  await rm(arbeitsverzeichnis, { recursive: true, force: true });
  for (const name of [quelleName, zielName]) await admin.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`).catch(() => undefined);
  await admin.end();
}
if (fehler) {
  console.error(fehler instanceof Error ? fehler.message : fehler);
  process.exit(1);
}
