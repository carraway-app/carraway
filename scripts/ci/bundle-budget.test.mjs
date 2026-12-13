// Aufruf: node --test scripts/ci/bundle-budget.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const skript = fileURLToPath(new URL("./bundle-budget.mjs", import.meta.url));

function pruefeVoll(t, portalDatei, bibliotheken = [], mitAnmeldung = true) {
  const dist = mkdtempSync(join(tmpdir(), "carraway-bundle-budget-"));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  mkdirSync(join(dist, "assets"));
  mkdirSync(join(dist, ".vite"));

  const manifest = {
    "src/start.tsx": { file: "assets/start-aB234567.js" },
    "src/i18n/kern.de.ts": { file: "assets/kern.de-aB234567.js" },
    ...(mitAnmeldung ? { "../../ee/web/src/anmelden.ts": { file: "assets/anmelden-aB234567.js" } } : {}),
    "src/extern/start.tsx": { file: "assets/start-xY234567.js" },
    "../../ee/web/src/portal/start.tsx": { file: portalDatei, imports: bibliotheken },
  };
  for (const datei of bibliotheken) manifest[datei] = { file: datei };
  for (const { file } of Object.values(manifest)) writeFileSync(join(dist, file), "export {};");
  writeFileSync(join(dist, ".vite/manifest.json"), JSON.stringify(manifest));

  const ergebnis = spawnSync(process.execPath, [skript, dist, "--voll"], { encoding: "utf8" });
  assert.ifError(ergebnis.error);
  return ergebnis;
}

test("Die Bibliothekssuche lässt den Vite-Hash des Portaleinstiegs aus", (t) => {
  for (const datei of ["assets/start-D2yZMPDf.js", "assets/start-_-pdfAb7.js"]) {
    const { status, stdout, stderr } = pruefeVoll(t, datei);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^OK +LP-Portal:/m);
  }
});

test("Bibliotheksnamen in statischen Importen werden weiterhin gemeldet", (t) => {
  const bibliotheken = ["assets/pdf.worker-CV1_wZ9B.js", "assets/qrcode-R__-m57p.js", "assets/exceljs-Ab12_cd3.js"];
  const { status, stderr } = pruefeVoll(t, "assets/start-aB234569.js", bibliotheken);
  assert.equal(status, 1);
  for (const datei of bibliotheken) assert.ok(stderr.includes(`Schwere Bibliothek im Anfangsumfang: ${datei}`), stderr);
});

test("Fehlt der Anmeldeabschnitt der Erweiterungen im Manifest, schlägt die Prüfung fehl", (t) => {
  const { status, stderr } = pruefeVoll(t, "assets/start-aB234569.js", [], false);
  assert.equal(status, 1);
  assert.ok(stderr.includes("Pflichtabschnitt ../../ee/web/src/anmelden.ts"), stderr);
});
