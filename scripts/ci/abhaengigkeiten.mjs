import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const ausnahmen = JSON.parse(readFileSync(new URL("./abhaengigkeiten-ausnahmen.json", import.meta.url), "utf8"));
const heute = new Date().toISOString().slice(0, 10);
const schluessel = ({ bereich, paket, id }) => JSON.stringify([bereich, paket, id]);
const aktiv = new Map();

for (const ausnahme of ausnahmen) {
  const { bereich, paket, id, bis, grund } = ausnahme;
  const datum = new Date(bis);
  if (!["workspace", "image"].includes(bereich) || !paket?.trim() || !/^GHSA-[a-z0-9-]+$/.test(id)
    || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || Number.isNaN(+datum) || datum.toISOString().slice(0, 10) !== bis || !grund?.trim()) {
    throw new Error("Ungültige Audit-Ausnahme. Erwartet: bereich, paket, id (GHSA), bis (UTC-Datum) und grund.");
  }
  if (bis < heute) {
    console.warn(`Audit-Ausnahme abgelaufen: ${paket} ${id} (${bis})`);
    continue;
  }
  if (aktiv.has(schluessel(ausnahme))) throw new Error(`Doppelte Audit-Ausnahme: ${paket} ${id}`);
  aktiv.set(schluessel(ausnahme), ausnahme);
}

function audit(befehl, argumente, feld) {
  const { status, stdout, stderr, error } = spawnSync(befehl, argumente, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (error) throw error;
  const ergebnis = JSON.parse(stdout);
  if (![0, 1].includes(status) || ergebnis.error || !ergebnis[feld] || !ergebnis.metadata?.vulnerabilities) {
    throw new Error(`Audit-Aufruf fehlgeschlagen: ${befehl} ${argumente.join(" ")} (Exit ${status})\n${stderr}`);
  }
  return Object.values(ergebnis[feld]);
}

function workspace(produktion) {
  return audit("pnpm", ["audit", "--json", ...(produktion ? ["--prod"] : [])], "advisories").map((fund) => ({
    bereich: "workspace", paket: fund.module_name, id: fund.github_advisory_id, schwere: fund.severity, produktion,
  }));
}

const workspaceProduktion = workspace(true);
const produktionsSchluessel = new Set(workspaceProduktion.map(schluessel));
const image = audit("npm", ["audit", "--prefix", "deploy/laufzeit", "--omit=dev", "--json"], "vulnerabilities")
  .flatMap((paket) => paket.via.filter((fund) => typeof fund === "object").map((fund) => ({
    bereich: "image", paket: fund.name, id: fund.url.split("/").at(-1), schwere: fund.severity, produktion: true,
  })));

const geprueft = new Set();
for (const fund of [...workspaceProduktion, ...workspace(false).filter((f) => !produktionsSchluessel.has(schluessel(f))), ...image]) {
  const key = schluessel(fund);
  if (geprueft.has(key)) continue;
  geprueft.add(key);
  const { schwere, produktion, bereich, paket, id } = fund;
  const meldung = `${schwere} ${paket} ${id} (${bereich}, ${produktion ? "Produktion" : "Entwicklung"})`;
  const ausnahme = aktiv.get(key);
  if (!produktion || !["high", "critical"].includes(schwere)) {
    console.warn(`Hinweis: ${meldung}`);
  } else if (ausnahme) {
    console.warn(`Befristete Ausnahme: ${meldung}, bis ${ausnahme.bis}: ${ausnahme.grund}`);
  } else {
    console.error(`Blockierend: ${meldung}`);
    process.exitCode = 1;
  }
}
console.log(`${geprueft.size} Advisory-Zuordnungen geprüft.`);
