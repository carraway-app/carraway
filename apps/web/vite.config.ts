import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";

// Die API läuft getrennt; im Entwicklungsbetrieb leitet Vite `/api` weiter, damit der Browser kein CORS braucht.
// `API_ZIEL` ersetzt den Standard (zum Beispiel für eine zweite Umgebung auf anderem Port).
const apiZiel = process.env.API_ZIEL ?? "http://localhost:8787";

/**
 * `vite build --mode analyse`: schreibt je Abschnitt die Module mit ihrer gezeichneten Größe nach `BUNDLE_BERICHT` (JSON, Standard
 * `bundle-bericht.json` im Arbeitsverzeichnis; nicht ins Repository legen). Grundlage, um Anfangsumfang und Budget zu senken.
 */
function bundleBericht(): Plugin {
  return {
    name: "carraway-bundle-bericht",
    apply: "build",
    generateBundle(_optionen, buendel) {
      const bericht = Object.values(buendel)
        .filter((e) => e.type === "chunk")
        .map((e) => ({
          datei: e.fileName,
          einstieg: e.isEntry,
          importe: e.imports,
          dynamisch: e.dynamicImports,
          groesse: e.code.length,
          module: Object.entries(e.modules)
            .map(([name, m]) => ({ name, groesse: m.renderedLength }))
            .sort((a, b) => b.groesse - a.groesse),
        }));
      writeFileSync(process.env.BUNDLE_BERICHT ?? "bundle-bericht.json", JSON.stringify(bericht, null, 1));
    },
  };
}

const OHNE_RAHMEN = /(^|\/)(?:Anmelden|Einrichtung|PasswortVergessen|PasswortSetzen|PasswortAendern|ZweiFaktor|PortalHinweis|NichtGefunden|Fehleransicht)-[^/]*\.js$/;

const stamm = (datei: string) => datei.replace(/-[A-Za-z0-9_-]{8}\.(?:js|css)$/, "");


/**
 * Die Vorladeliste einer nachgeladenen Seite (`__vite__mapDeps` im Startabschnitt) nennt nur Abschnitte, die der Browser zu diesem Zeitpunkt noch
 * nicht hat. Vite listet auch die Abschnitte, die der Abschnitt mit dem dynamischen Import selbst statisch einbindet (React, Router, Wörterbuch,
 * gemeinsame Bausteine); sie sind beim Aufruf längst geladen, die Einträge kosten nur Bytes im Startpaket. `vorladeListeKuerzen` lässt sie weg;
 * Reihenfolge und Parallelität der übrigen Ladevorgänge bleiben unverändert. Gemeinsam genutzt von `ee/web/vite.config.ts`.
 */
export function vorladeListeKuerzen() {
  const importe = new Map<string, string[]>();
  const geladen = (datei: string, gesehen = new Set<string>()): Set<string> => {
    if (gesehen.has(datei)) return gesehen;
    gesehen.add(datei);
    for (const i of importe.get(datei) ?? []) geladen(i, gesehen);
    return gesehen;
  };
  const plugin: Plugin = {
    name: "carraway-vorladeliste-kuerzen",
    apply: "build",
    generateBundle: {
      order: "pre",
      handler(_optionen, buendel) {
        for (const e of Object.values(buendel)) if (e.type === "chunk") importe.set(e.fileName, e.imports);
      },
    },
  };
  /**
   * Gibt die Abhängigkeiten ohne die zurück, die der Abschnitt `hostId` ohnehin statisch eingebunden hat. Zusätzlich entfallen die des Rahmens der
   * Anwendung (`AnwendungsHuelle`): Er ist geladen, bevor eine Seite im Rahmen öffnet (`beforeLoad` der Wurzel in `router.tsx`). Die Seiten ohne diesen
   * Rahmen (Anmeldung, Einrichtung, Fehler- und Hinweisseiten) behalten die volle Liste.
   */
  const kuerzen = (abhaengig: string[], hostId: string, datei: string): string[] => {
    const schon = geladen(hostId);
    if (!OHNE_RAHMEN.test(datei)) {
      const rahmen = [...importe.keys()].find((k) => /(^|\/)AnwendungsHuelle-[^/]*\.js$/.test(k));
      if (rahmen) geladen(rahmen, schon);
    }
    // Der Abschnitt der Seite selbst entfällt ebenfalls: Der dynamische Import lädt ihn im selben Zug.
    // Die Stilvorlage eines Abschnitts trägt dessen Namen (`index-<Hash>.css` zu `index-<Hash>.js`); sie lädt mit dem Abschnitt.
    const namen = new Set([...schon].map(stamm));
    return abhaengig.filter((pfad) => (pfad.endsWith(".css") ? !namen.has(stamm(pfad)) : pfad !== datei && !schon.has(pfad)));
  };
  return { plugin, kuerzen };
}

const vorladen = vorladeListeKuerzen();

export default defineConfig(({ mode }) => ({
  // Der Shim für ältere React-Versionen entfällt: React 19 hat `useSyncExternalStore` selbst (spart rund 0,8 kB gzip).
  resolve: { alias: [{ find: /^use-sync-external-store\/shim$/, replacement: fileURLToPath(new URL("./src/lib/sync-store-shim.ts", import.meta.url)) }] },
  plugins: [react(), vorladen.plugin, ...(mode === "analyse" ? [bundleBericht()] : [])],
  server: { proxy: { "/api": apiZiel } },
  preview: { proxy: { "/api": apiZiel } },
  // Das Manifest nutzt `scripts/ci/bundle-budget.mjs`, um den Anfangsumfang je Einstieg zu messen.
  build: { manifest: true, modulePreload: { polyfill: false, resolveDependencies: (datei, abhaengig, { hostId }) => vorladen.kuerzen(abhaengig, hostId, datei) } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
    // Obergrenze je Test (siehe `asyncUtilTimeout` in setup.ts); ein gesunder Test braucht weit weniger.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
}));
