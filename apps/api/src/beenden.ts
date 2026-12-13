import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { Logger } from "./beobachtung/protokoll";

/** Vorgabe für die Frist, in der laufende Anfragen beim Stopp zu Ende laufen dürfen (`API_STOPP_FRIST_MS`). */
export const STOPP_FRIST_MS = 20_000;

export function stoppFrist(env: Record<string, string | undefined> = process.env): number {
  const roh = env.API_STOPP_FRIST_MS?.trim();
  const wert = roh ? Number(roh) : NaN;
  return Number.isInteger(wert) && wert >= 0 ? wert : STOPP_FRIST_MS;
}

type Fetch<A extends unknown[]> = (anfrage: Request, ...rest: A) => Response | Promise<Response>;

export interface GeordneterStopp {
  /** Umschließt `app.fetch`: zählt laufende Handler und weist nach Beginn des Stopps neue Anfragen mit 503 ab. */
  umschliesse<A extends unknown[]>(fetch: Fetch<A>): Fetch<A>;
  /** Zählt Antworten, bis sie geschrieben oder abgebrochen sind (auch gestreamte Antworten nach dem Ende des Handlers). */
  haengeAn(server: Server): void;
  /** Beginnt den Stopp; ein zweiter Aufruf gibt denselben Ablauf zurück. */
  beenden(): Promise<void>;
  /** Anzahl laufender Anfragen (Handler und noch offene Antworten). */
  readonly laufend: number;
}

export interface StoppOptionen {
  /** Höchstens so lange warten laufende Anfragen, danach werden die Verbindungen geschlossen. */
  frist: number;
  logger: Logger;
  /** Läuft zuerst (z. B. WebSocket-Verbindungen der Live-Aktualisierung schließen). */
  vorher?: () => unknown;
  /** Läuft zuletzt, wenn keine Anfrage mehr läuft oder die Frist abgelaufen ist (Datenbank-Pools schließen). */
  schliessen: () => Promise<unknown>;
  /** Danach, etwa `process.exit(0)`. */
  danach?: () => void;
}

const STOPP_ANTWORT = JSON.stringify({ error: { code: "server_stopping", message: "The server is shutting down. Please try again in a moment." } });

/**
 * Geordneter Stopp der API (SIGTERM, SIGINT): keine neuen Verbindungen und Anfragen mehr, laufende Anfragen enden mit ihrer Antwort,
 * erst danach schließen die Datenbank-Pools. Nach der Frist werden verbliebene Verbindungen getrennt und die Pools trotzdem geschlossen.
 * Eine Anfrage zählt, solange ihr Handler läuft oder ihre Antwort noch nicht geschrieben ist; bricht der Client ab, läuft der Handler
 * mit seiner Datenbankverbindung trotzdem zu Ende.
 */
export function geordneterStopp(o: StoppOptionen): GeordneterStopp {
  let laufend = 0;
  let stoppt = false;
  let server: Server | undefined;
  let ablauf: Promise<void> | undefined;
  const wartende = new Set<() => void>();

  const beginne = () => {
    laufend++;
  };
  const ende = () => {
    laufend--;
    if (stoppt) server?.closeIdleConnections();
    if (laufend === 0) for (const w of wartende) w();
  };
  const leer = () => (laufend === 0 ? Promise.resolve() : new Promise<void>((r) => wartende.add(r)));

  return {
    get laufend() {
      return laufend;
    },
    umschliesse(fetch) {
      return async (anfrage, ...rest) => {
        if (stoppt) return new Response(STOPP_ANTWORT, { status: 503, headers: { "content-type": "application/json", connection: "close", "retry-after": "5" } });
        beginne();
        try {
          return await fetch(anfrage, ...rest);
        } finally {
          ende();
        }
      };
    },
    haengeAn(s) {
      server = s;
      s.on("request", (_anfrage: IncomingMessage, antwort: ServerResponse) => {
        beginne();
        antwort.once("close", ende);
      });
    },
    beenden() {
      ablauf ??= (async () => {
        stoppt = true;
        o.logger("info", "API beendet sich", { laufend });
        try {
          await o.vorher?.();
        } catch {
          // Der Stopp geht weiter, auch wenn das Schließen der Live-Verbindungen scheitert.
        }
        server?.close();
        server?.closeIdleConnections();
        let frist: ReturnType<typeof setTimeout> | undefined;
        const fertig = await Promise.race([leer().then(() => true), new Promise<false>((r) => (frist = setTimeout(() => r(false), o.frist)))]);
        clearTimeout(frist);
        if (!fertig) o.logger("warn", "Frist für laufende Anfragen abgelaufen", { laufend, fristMs: o.frist });
        server?.closeAllConnections();
        try {
          await o.schliessen();
        } finally {
          o.danach?.();
        }
      })();
      return ablauf;
    },
  };
}
