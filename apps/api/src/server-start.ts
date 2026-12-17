import { initialisiereEinrichtung } from "./anmeldung/einrichtung";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { erstelleDb } from "@carraway/db";
import { erstelleApp } from "./app";
import { LiveDienst } from "./live/dienst";
import type { ApiErweiterung } from "./erweiterung";
import { loggerAusUmgebung } from "./beobachtung/protokoll";
import { datenbankUrl, ladeKonfiguration } from "./konfiguration";
import { verlangeMigrationsstandBeimStart } from "./migrationsstand";
import { geordneterStopp, stoppFrist } from "./beenden";

/** Startet die API; Einstieg „Kern“ in `server.ts` (ohne Erweiterungen), „Voll“ in `ee/api/src/server.ts`. */
export async function starteServer(erweiterungen: readonly ApiErweiterung[] = [], wartungsPfad?: string, urspruenge?: string[]): Promise<void> {
  const logger = loggerAusUmgebung("api");
  const port = Number(process.env.PORT ?? 8787);

  const { db, pool } = erstelleDb(datenbankUrl());
  await verlangeMigrationsstandBeimStart(db, "api", logger);
  const konfig = ladeKonfiguration(urspruenge ? { ...process.env, APP_ORIGIN: urspruenge.join(",") } : process.env);
  await initialisiereEinrichtung(db, process.env.SETUP_TOKEN, (zeile) => process.stdout.write(`${zeile}\n`));
  const sperrPool = wartungsPfad ? erstelleDb(datenbankUrl()) : undefined;
  const wartung = sperrPool && wartungsPfad ? { db: sperrPool.db, pfad: wartungsPfad } : undefined;
  const app = erstelleApp(db, { ...konfig, logger, pool, erweiterungen, ...(wartung && { wartung }) });
  // Geordneter Stopp (#569): laufende Anfragen enden mit ihrer Antwort, bevor die Pools schließen; neue bekommen 503.
  const live: { dienst?: LiveDienst } = {};
  const stopp = geordneterStopp({
    frist: stoppFrist(),
    logger,
    vorher: () => live.dienst?.beende(),
    schliessen: () => Promise.all([pool.end(), sperrPool?.pool.end()]),
    danach: () => process.exit(0),
  });
  const server = serve({ fetch: stopp.umschliesse(app.fetch), port, hostname: process.env.API_HOST || undefined }, (info) => {
    logger("info", "API gestartet", { port: info.port, umgebung: konfig.umgebung, weboberflaeche: konfig.webVerzeichnis !== undefined, metriken: konfig.metrikenToken !== undefined });
  });
  // Live-Aktualisierung über WebSocket (#161) unter `/api/v1/live`; Anmeldung und Rechte über die Route `GET /live` der App.
  stopp.haengeAn(server as Server);
  live.dienst = new LiveDienst({ db, pool, app, logger });
  live.dienst.haengeAn(server as Server);

  const beenden = () => void stopp.beenden();
  process.on("SIGINT", beenden);
  process.on("SIGTERM", beenden);
}
