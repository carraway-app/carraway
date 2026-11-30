// Compare a verified backup before accepting writes on the restored installation.
import { execFileSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import pg from "pg";

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function required(name) {
  const value = process.env[name];
  check(value, `Set ${name}.`);
  return value;
}

const digest = (data) => createHash("sha256").update(data).digest("hex");
const same = (a, b, name) => check(isDeepStrictEqual(a, b), `${name} differs between installations.`);
const byId = (rows) => rows.toSorted((a, b) => a.id.localeCompare(b.id));

function endpoint(prefix) {
  return {
    url: new URL(required(`${prefix}_API_ORIGIN`)).origin,
    database: new URL(required(`${prefix}_DATABASE_URL`)),
  };
}

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const characters = secret.toUpperCase().replaceAll(/\s|=/g, "");
  check(/^[A-Z2-7]+$/.test(characters), "HANDOVER_TOTP_SECRET must be Base32.");
  const bits = [...characters].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac.at(-1) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function request(endpoint, path, { cookie, body } = {}) {
  const headers = { origin: endpoint.url };
  if (cookie) headers.cookie = cookie;
  if (body) headers["content-type"] = "application/json";
  return fetch(`${endpoint.url}/api/v1${path}`, {
    headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    redirect: "error", signal: AbortSignal.timeout(60_000),
  });
}

async function read(endpoint, path, options) {
  const response = await request(endpoint, path, options);
  check(response.ok, `${endpoint.url} ${path}: HTTP ${response.status}.`);
  return response;
}

async function signIn(endpoint, email, password, factor) {
  const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(";", 1)[0]).join("; ");
  const first = await read(endpoint, "/auth/sign-in/email", { body: { email, password } });
  check((await first.json()).twoFactorRedirect, `${endpoint.url} did not request a second factor.`);
  const second = await read(endpoint, "/auth/two-factor/verify-totp", {
    cookie: cookies(first), body: { code: totp(factor) },
  });
  return { cookie: cookies(second) };
}

const hostingTables = [
  "auslesung", "ki_nutzung", "ki_tarif", "deal_draft", "board_proposal", "board_resolution",
  "early_warning_finding", "early_warning_rule", "fund_criteria", "morning_list_entry", "nightly_run",
  "deal_vorschlag", "vertragsfrist", "bericht_anforderung", "ki_entwurf", "bericht_ki_freigabe", "vorgang_zuordnung",
  "betreiber_installation", "betreiber_ereignis", "betreiber_einladung", "betreiber_konfigurationsanfrage",
  "investor_benutzer", "investor_zugang", "werte_schluessel", "excel_uebernahme", "fonds_offenlegung",
  "mcp_oauth_client", "mcp_oauth_code", "mcp_oauth_token", "mcp_oauth_verbindung",
];

async function databaseSnapshot(client) {
  const query = async (sql) => (await client.query(sql)).rows;
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const tables = {};
  for (const table of ["fonds", "beteiligung", "kennzahl_wert", "dokument_verknuepfung", "bericht_freigabe",
    "benutzer", "konto", "zwei_faktor", "api_schluessel", "webhook", ...hostingTables]) {
    const row = table === "zwei_faktor" ? "to_jsonb(t) - ARRAY['secret', 'backup_codes']" : "to_jsonb(t)";
    // Identifiers are static above. Compare sorted row digests without printing database contents.
    [tables[table]] = await query(`
      SELECT count(*)::int AS count, encode(sha256(convert_to(coalesce(string_agg(hash, '' ORDER BY hash), ''), 'UTF8')), 'hex') AS hash
      FROM (SELECT encode(sha256(convert_to((${row})::text, 'UTF8')), 'hex') AS hash FROM public."${table}" t) rows`);
  }
  return {
    tables,
    migrations: await query("SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at"),
    periods: await query("SELECT periode_ende::text AS date, count(*)::int AS count FROM kennzahl_wert GROUP BY 1 ORDER BY 1"),
    documents: await query("SELECT id, sha256, gespeichert_unter AS path FROM dokument WHERE status = 'aktiv' ORDER BY id"),
    reports: await query(`SELECT id, format, datei_sha256 AS sha256, datei_schluessel AS path
      FROM bericht WHERE status = 'freigegeben' ORDER BY id`),
    sessions: (await query("SELECT count(*)::int AS count FROM sitzung"))[0].count,
  };
}

async function verifyFiles(source, target, credentials, rows, route) {
  let pdfs = 0;
  for (const file of rows) {
    const blobs = [];
    for (const [index, endpoint] of [source, target].entries()) {
      const response = await read(endpoint, `/${route}/${file.id}/file`, credentials[index]);
      const bytes = Buffer.from(await response.arrayBuffer());
      check(digest(bytes) === file.sha256, `${endpoint.url} ${route}/${file.id}: SHA-256 mismatch.`);
      blobs.push(bytes);
    }
    if (file.format === "pdf") {
      const texts = blobs.map((input) => execFileSync("pdftotext", ["-", "-"], { input, encoding: "utf8" }).trim());
      check(texts[0] && texts[0] === texts[1], `Report ${file.id}: extracted PDF text is empty or differs.`);
      pdfs++;
    }
  }
  return pdfs;
}

async function main() {
  const source = endpoint("SOURCE");
  const target = endpoint("TARGET");
  const databaseAddress = (endpoint) => endpoint.database.host + endpoint.database.pathname;
  check(source.url !== target.url && databaseAddress(source) !== databaseAddress(target), "Use separate installations and databases.");
  const dates = required("HANDOVER_DATES").split(",");
  check(dates.length >= 2 && new Set(dates).size === dates.length && dates.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)),
    "Set HANDOVER_DATES to at least two distinct dates (YYYY-MM-DD, comma-separated).");
  const asOf = required("HANDOVER_AS_OF");
  check(Number.isFinite(Date.parse(asOf)), "Set HANDOVER_AS_OF to the shared cutover timestamp.");
  const investment = required("HANDOVER_CAP_TABLE_INVESTMENT");
  check(/^[\da-f-]{36}$/i.test(investment), "Use an investment UUID.");
  const archive = required("HANDOVER_EXPORT_ZIP");
  const email = required("HANDOVER_EMAIL");
  const password = required("HANDOVER_PASSWORD");
  const factor = required("HANDOVER_TOTP_SECRET");

  const databases = [source, target].map(({ database }) => new pg.Client({ connectionString: database.href, connectionTimeoutMillis: 5_000 }));
  let snapshots;
  try {
    await Promise.all(databases.map((db) => db.connect()));
    snapshots = await Promise.all(databases.map(databaseSnapshot));
  } finally {
    await Promise.all(databases.map((db) => db.end()));
  }
  const [before, after] = snapshots;
  for (const table of Object.keys(before.tables)) same(before.tables[table], after.tables[table], `Database table ${table}`);
  same(before.migrations, after.migrations, "Migration journal");
  same(before.periods, after.periods, "Metric periods");
  same(before.documents, after.documents, "Active document metadata");
  same(before.reports, after.reports, "Approved report metadata");
  check(before.tables.fonds.count > 0 && before.tables.beteiligung.count > 0 && before.periods.length >= 2
    && before.documents.length > 0 && before.reports.some((report) => report.format === "pdf"),
  "The example needs funds, investments, metrics for two periods, active documents and an approved PDF.");
  console.log(`Database: ${before.tables.fonds.count} funds, ${before.tables.beteiligung.count} investments, ${before.tables.kennzahl_wert.count} metric values across ${before.periods.length} period ends, ${before.tables.konto.count} accounts, ${before.tables.zwei_faktor.count} second factors (metadata), ${before.migrations.length} matching migrations.`);
  console.log(`Tenant session rows observed: source ${before.sessions}, destination ${after.sessions} (live counts).`);

  const manifest = JSON.parse(execFileSync("unzip", ["-p", archive, "manifest.json"], { encoding: "utf8" }));
  const exported = new Map(manifest.dateien.map((file) => [file.pfad, file.sha256]));
  for (const file of before.reports) same(exported.get(file.path), file.sha256, `Export manifest for report ${file.id}`);
  const documentsInZip = before.documents.filter((file) => exported.has(file.path)).length;
  console.log(`Full export: ${Object.keys(manifest.tabellen).length} CSV tables, ${manifest.tabellen.dokument} document rows, ${documentsInZip} active document files, ${before.reports.length} matching approved report entries.`);
  for (const table of [...hostingTables, "konto", "zwei_faktor", "sitzung"]) {
    const count = before.tables[table]?.count;
    const rows = Object.hasOwn(manifest.tabellen, table) ? `${manifest.tabellen[table]} rows` : "absent";
    console.log(`  ${table}: ${count === undefined ? "live counts above" : `${count} matching database rows`}; ZIP ${rows}.`);
  }

  const environments = await Promise.all([source, target].map(async (e) => (await read(e, "/environment")).json()));
  check(environments[0].modules.length > 0 && environments[1].modules.length === 0, "Expected the full build as source and the core as destination.");
  const credentials = await Promise.all([source, target].map((e) => signIn(e, email, password, factor)));
  const previousCookie = process.env.HANDOVER_SOURCE_COOKIE;
  if (previousCookie) {
    await read(source, "/me", { cookie: previousCookie });
    const previousSession = await request(target, "/me", { cookie: previousCookie });
    check([401, 403].includes(previousSession.status), "A source session captured before backup still works on the destination.");
    console.log(`API: source cookie captured before backup rejected by destination (HTTP ${previousSession.status}).`);
  }
  const compare = async (path, select = (data) => data) => {
    const values = await Promise.all([source, target].map(async (e, i) => select(await (await read(e, path, credentials[i])).json())));
    same(values[0], values[1], path);
    return values[0];
  };
  const identity = await compare("/me", ({ id, twoFactorEnabled }) => ({ id, twoFactorEnabled }));
  check(identity.twoFactorEnabled, "The signed-in account has no second factor.");
  const users = await compare("/users", (data) => byId(data.data));
  const funds = await compare("/funds", (data) => byId(data.data));
  same(funds.length, before.tables.fonds.count, "Fund visibility for the verifier account");
  let fundDates = 0;
  for (const fund of funds) {
    for (const date of dates) {
      const query = new URLSearchParams({ asOf: date, knowledgeDate: asOf });
      const overview = await compare(`/funds/${fund.id}/overview?${query}`);
      check(overview.asOf === date && Object.keys(overview.metrics ?? {}).length > 0,
        "The fund overview did not return metrics for the requested date.");
      fundDates++;
    }
  }
  const capTable = await compare(`/investments/${investment}/cap-table?asOf=${[...dates].sort()[0]}`);
  check(capTable.rows?.length > 0, "Choose an investment with a populated cap table on the earlier date.");
  const pdfs = await verifyFiles(source, target, credentials, before.reports, "reports");
  await verifyFiles(source, target, credentials, before.documents, "documents");
  const statuses = await Promise.all([source, target].map(async (e, i) => (await read(e, "/operations/status", credentials[i])).json()));
  check(statuses.every((status) => status.database.reachable && status.migrations.ok && status.storage.writable),
    "An installation reports a database, migration or storage error.");
  console.log(`API: ${users.length} users, password and TOTP accepted on both stacks.`);
  console.log(`API: ${fundDates} fund/date overviews match, ${capTable.rows.length} cap table rows match, ${before.documents.length} documents and ${before.reports.length} approved reports match SHA-256, ${pdfs} PDFs opened with identical text.`);
  console.log("Handover verification passed.");
}

await main().catch((error) => {
  console.error(`Handover verification failed: ${error.message}`);
  process.exitCode = 1;
});
