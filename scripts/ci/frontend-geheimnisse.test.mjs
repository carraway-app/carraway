import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const skript = fileURLToPath(new URL("./frontend-geheimnisse.mjs", import.meta.url));

function arbeitsbereich(t) {
  const cwd = mkdtempSync(join(tmpdir(), "carraway-frontend-geheimnisse-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const schreiben = (name, inhalt) => {
    const datei = join(cwd, name);
    mkdirSync(dirname(datei), { recursive: true });
    writeFileSync(datei, inhalt);
  };
  schreiben("apps/web/dist/index.html", "<main>Beispiel</main>");
  schreiben("packages/ui/src/index.ts", "export {};");
  schreiben("packages/rechenkern/src/index.ts", "export {};");
  schreiben("deploy/.env.example", "DEMO_PASSWORD=\nAPP_ORIGIN=\n");
  schreiben("apps/api/src/konfiguration.ts", "const wert = env.INTERNES_GEHEIMNIS;");
  schreiben("scripts/ci/frontend-geheimnisse-ausnahmen.json", "[]");

  const starten = (variante) => {
    const ergebnis = spawnSync(process.execPath, [skript, variante], { cwd, encoding: "utf8" });
    assert.ifError(ergebnis.error);
    return ergebnis;
  };
  return { schreiben, starten };
}

test("Kern allein akzeptiert saubere Builds, begründete öffentliche Namen und Zugriffe in Tests und Werkzeugen", (t) => {
  const { schreiben, starten } = arbeitsbereich(t);
  schreiben("apps/web/src/start.ts", 'export const name = "VITE_OEFFENTLICHE_OPTION";');
  schreiben("apps/web/src/start.test.ts", "process.env.TEST = '1';");
  schreiben("apps/web/src/test/setup.ts", "import.meta.env.MODE;");
  schreiben("apps/web/vite.config.ts", "process.env.API_ZIEL;");
  schreiben("apps/web/dist/assets/start.js", 'const name = "VITE_OEFFENTLICHE_OPTION"; const option = "APP_ORIGIN";');
  schreiben("scripts/ci/frontend-geheimnisse-ausnahmen.json", JSON.stringify([
    { name: "VITE_OEFFENTLICHE_OPTION", grund: "Öffentliche Testoption" },
  ]));

  const { status, stderr } = starten("--kern");
  assert.equal(status, 0, stderr);
  assert.equal(stderr, "");
});

test("Voll meldet Fundorte und Muster aus Browserquellen und gebauten Dateien ohne Trefferwerte", (t) => {
  const { schreiben, starten } = arbeitsbereich(t);
  schreiben("ee/web/src/portal/start.tsx", 'import.meta["env"].MODE; const name = "VITE_PORTAL";');
  schreiben("ee/excel-addin/src/start.ts", 'process?.["env"].MODUS;');
  schreiben("ee/web/dist/index.html", "<main>Beispiel</main>");
  schreiben("ee/web/dist/assets/start.js.map", "{}");
  const signaturen = [
    ["PostgreSQL-Adresse", "postgres://demo:beispiel@localhost/demo"],
    ["Privater Schlüsselblock", ["-----BEGIN", "OPENSSH", "PRIVATE", "KEY-----"].join(" ")],
    ["Schlüsselpräfix sk-", "sk-" + "0".repeat(16)],
    ["Schlüsselpräfix sk_live_", "sk_live_" + "0".repeat(16)],
    ["Schlüsselpräfix AKIA/ASIA", "AKIA" + "0".repeat(16)],
    ["GitHub-Schlüsselpräfix", "ghp_" + "0".repeat(16)],
    ["JWT-ähnliche Zeichenfolge", "eyJ9.eyJ9." + "0".repeat(16)],
    ["Öffentliche Variable mit Präfix NEXT_PUBLIC_", "NEXT_PUBLIC_UNBEKANNT"],
  ];
  const datei = "ee/web/dist/excel-addin/funktionen.js";
  schreiben(datei, JSON.stringify([...signaturen.map(([, wert]) => wert), "DEMO_PASSWORD", "INTERNES_GEHEIMNIS"]));

  const { status, stderr, stdout } = starten("--voll");
  assert.equal(status, 1, stderr);
  for (const [muster, wert] of signaturen) {
    assert.ok(stderr.includes(`"${datei}": ${muster}`), muster);
    assert.ok(!stderr.includes(wert) && !stdout.includes(wert), muster);
  }
  for (const meldung of [
    '"ee/web/src/portal/start.tsx": import.meta.env',
    '"ee/web/src/portal/start.tsx": Öffentliche Variable mit Präfix VITE_',
    '"ee/excel-addin/src/start.ts": process.env',
    '"ee/web/dist/assets/start.js.map": Quellkarte (.map)',
    `"${datei}": Geheimer Variablenname (DEMO_PASSWORD)`,
    `"${datei}": Geheimer Variablenname (INTERNES_GEHEIMNIS)`,
  ]) assert.ok(stderr.includes(meldung), meldung);
});

test("Ein fehlender Build und eine unbegründete Ausnahme sind Fehler", (t) => {
  const { schreiben, starten } = arbeitsbereich(t);
  schreiben("ee/web/src/start.ts", "export {};");
  schreiben("ee/excel-addin/src/start.ts", "export {};");
  const fehlt = starten("--voll");
  assert.equal(fehlt.status, 2);
  assert.match(fehlt.stderr, /ee\/web\/dist\/index\.html/);

  schreiben("scripts/ci/frontend-geheimnisse-ausnahmen.json", '[{"name":"VITE_OPTION","grund":" "}]');
  const ausnahme = starten("--kern");
  assert.equal(ausnahme.status, 2);
  assert.match(ausnahme.stderr, /Begründung/);
});
