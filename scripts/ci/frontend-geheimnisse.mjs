import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const varianten = process.argv.slice(2);
if (varianten.length !== 1 || !["--kern", "--voll"].includes(varianten[0])) {
  console.error("Aufruf nach dem Build: node scripts/ci/frontend-geheimnisse.mjs --kern|--voll");
  process.exit(2);
}

const voll = varianten[0] === "--voll";
const dist = voll ? "ee/web/dist" : "apps/web/dist";
const pakete = ["apps/web", "packages/ui", "packages/rechenkern",
  ...(voll ? ["ee/web", "ee/excel-addin"] : [])];
const oeffentlicheVariable = /\b(VITE_|NEXT_PUBLIC_)[A-Z0-9_]+\b/gi;
const zugriffe = [
  ["import.meta.env", /\bimport\s*\.\s*meta\s*(?:(?:\?\.|\.)\s*env\b|(?:\?\.\s*)?\[\s*['"`]env['"`]\s*\])/],
  ["process.env", /\bprocess\s*(?:(?:\?\.|\.)\s*env\b|(?:\?\.\s*)?\[\s*['"`]env['"`]\s*\])/],
];
const buildMuster = [
  ["PostgreSQL-Adresse", /\bpostgres(?:ql)?:\/\//i],
  ["Privater Schlüsselblock", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ["Schlüsselpräfix sk-", /\bsk-[A-Za-z0-9_-]{12,}/],
  ["Schlüsselpräfix sk_live_", /\bsk_live_[A-Za-z0-9]{12,}/],
  ["Schlüsselpräfix AKIA/ASIA", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["GitHub-Schlüsselpräfix", /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{12,}/],
  ["JWT-ähnliche Zeichenfolge", /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{8,}/],
];

function lesen(datei) {
  try {
    return readFileSync(datei, "utf8");
  } catch {
    throw new Error(`${JSON.stringify(datei)}: Datei konnte nicht gelesen werden.`);
  }
}

function* dateienIn(ordner, erzeugnisse = new Set()) {
  let eintraege;
  try {
    eintraege = readdirSync(ordner, { withFileTypes: true });
  } catch {
    throw new Error(`${JSON.stringify(ordner)}: Verzeichnis konnte nicht gelesen werden.`);
  }
  for (const eintrag of eintraege) {
    const pfad = join(ordner, eintrag.name);
    if (erzeugnisse.has(pfad)) continue;
    if (eintrag.isDirectory()) yield* dateienIn(pfad, erzeugnisse);
    else yield pfad;
  }
}

function ausnahmenLaden() {
  const pfad = "scripts/ci/frontend-geheimnisse-ausnahmen.json";
  const inhalt = lesen(pfad);
  let eintraege;
  try {
    eintraege = JSON.parse(inhalt);
  } catch {
    throw new Error(`${pfad}: Ungültiges JSON.`);
  }
  if (!Array.isArray(eintraege) || eintraege.some((eintrag) =>
    !/^(?:VITE_|NEXT_PUBLIC_)[A-Z0-9_]+$/i.test(eintrag?.name ?? "") ||
    typeof eintrag?.name !== "string" ||
    typeof eintrag?.grund !== "string" || !eintrag.grund.trim())) {
    throw new Error(`${pfad}: Jeder Eintrag braucht einen exakten Variablennamen und eine Begründung.`);
  }
  return new Set(eintraege.map(({ name }) => name));
}

function geheimeVariablen() {
  const beispiel = lesen("deploy/.env.example");
  const api = lesen("apps/api/src/konfiguration.ts");
  const namen = [
    ...Array.from(beispiel.matchAll(/^\s*([A-Z][A-Z0-9_]+)\s*=/gm), ([, name]) => name),
    ...(api.match(/\b[A-Z][A-Z0-9_]+\b/g) ?? []),
  ];
  // Öffentliche Einstellungen wie Ports, Ursprünge oder Modellnamen sind keine Zugangsdaten.
  return new Set(namen.filter((name) =>
    /^(?:DATABASE_URL|AWS_ACCESS_KEY_ID)$|(?:^|_)(?:PASSWORD|PASSWORT|SECRET|GEHEIMNIS|TOKEN|KEY|SCHLUESSEL)(?:_|$)/.test(name)));
}

function pruefen() {
  const ausnahmen = ausnahmenLaden();
  const geheim = geheimeVariablen();
  const erzeugnisse = new Set([
    ...pakete.flatMap((paket) => ["dist", "node_modules", "coverage"].map((ordner) => join(paket, ordner))),
    "apps/web/.impeccable",
    "ee/web/oeffentlich/excel-addin",
  ]);
  let fehler = 0;
  const melden = (datei, muster) => {
    console.error(`${JSON.stringify(datei)}: ${muster}`);
    fehler++;
  };
  const variablenPruefen = (datei, inhalt) => {
    const unerlaubt = new Set([...inhalt.matchAll(oeffentlicheVariable)]
      .filter(([name]) => !ausnahmen.has(name))
      .map(([, praefix]) => praefix.toUpperCase()));
    for (const praefix of unerlaubt) melden(datei, `Öffentliche Variable mit Präfix ${praefix}`);
  };

  for (const paket of pakete) {
    for (const datei of dateienIn(paket, erzeugnisse)) {
      const name = basename(datei);
      if (!/\.(?:[cm]?[jt]sx?|html|json|css|svg|xml|webmanifest)$/.test(name) && !/^\.env(?:\.|$)/.test(name)) continue;
      const inhalt = lesen(datei);
      variablenPruefen(datei, inhalt);
      // Build-Werkzeuge wie vite.config.ts und bauen.ts laufen in Node.
      const browser = /\/(?:src|public|oeffentlich)\//.test(datei) || name === "index.html";
      const test = /\/(?:test|tests|__tests__|__mocks__|__fixtures__)\/|\.(?:test|spec)\./.test(datei);
      if (browser && !test) {
        for (const [muster, regel] of zugriffe) {
          if (regel.test(inhalt)) melden(datei, muster);
        }
      }
    }
  }

  lesen(join(dist, "index.html"));
  for (const datei of dateienIn(dist)) {
    if (/\.map$/i.test(datei)) {
      melden(datei, "Quellkarte (.map)");
      continue;
    }
    const inhalt = lesen(datei);
    variablenPruefen(datei, inhalt);
    for (const [muster, regel] of buildMuster) {
      if (regel.test(inhalt)) melden(datei, muster);
    }
    const woerter = new Set(inhalt.match(/\b[A-Z][A-Z0-9_]+\b/g));
    for (const name of geheim) {
      if (woerter.has(name)) melden(datei, `Geheimer Variablenname (${name})`);
    }
  }

  if (!fehler) console.log(`Frontend-Geheimnisprüfung bestanden (${dist}).`);
  return fehler ? 1 : 0;
}

try {
  process.exitCode = pruefen();
} catch (fehler) {
  console.error(fehler.message);
  process.exitCode = 2;
}
