import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { erstelleDb, pruefeSeedErlaubt } from "../src/index";
import { verlangeDatenbankUrl } from "../src/schutz";
import { demoSpracheAus, erzeugeDemodaten, schreibeDemodaten, vervollstaendigeDemodaten, zugangsdokument } from "../src/demo/index";

// Vor allem anderen: Im Echtbestand wird weder geschrieben noch gelöscht.
pruefeSeedErlaubt(process.env.CARRAWAY_UMGEBUNG);

// Der Seed leert die Datenbank: nie gegen eine angenommene Vorgabe.
const url = verlangeDatenbankUrl(["DATABASE_URL"], "Seed");
const sprache = demoSpracheAus(process.env.DEMO_SPRACHE);
const daten = erzeugeDemodaten({ seed: 1, sprache });
const { db, pool } = erstelleDb(url);
try {
  await schreibeDemodaten(db, daten);
  await vervollstaendigeDemodaten(db, daten, sprache);
} finally {
  await pool.end();
}
writeFileSync(fileURLToPath(new URL("../demo-accounts.md", import.meta.url)), zugangsdokument());
for (const [name, zeilen] of Object.entries(daten)) console.log(`${name.padEnd(20)} ${zeilen.length}`);
console.log("Demo-Zugänge: packages/db/demo-accounts.md (nur lokale Entwicklung)");
