import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { request, type Server } from "node:http";
import { serve } from "@hono/node-server";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { geordneterStopp, stoppFrist } from "../beenden";
import { lese } from "../zeitlimit";
import { oeffneTestdb } from "./hilfen";

const offen: Server[] = [];
afterEach(() => {
  for (const s of offen.splice(0)) s.closeAllConnections();
});

/** Server mit einer langsamen Leseanfrage gegen die Test-Datenbank; der Stopp schließt den Pool wie in `server-start.ts`. */
async function starte(frist = 5_000) {
  const { db, pool } = oeffneTestdb();
  const protokoll: string[] = [];
  const app = new Hono()
    .get("/langsam", async (c) => {
      const zeilen = await lese(db, (tx) => tx.execute<{ wert: number }>(sql`SELECT pg_sleep(0.4), 1 AS wert`));
      protokoll.push("antwort");
      return c.json({ wert: zeilen.rows[0]?.wert }, 200);
    })
    .get("/haengt", async (c) => {
      await new Promise((r) => setTimeout(r, 10_000));
      return c.json({}, 200);
    })
    .get("/schnell", (c) => c.json({ ok: true }, 200));
  const danach = vi.fn();
  const stopp = geordneterStopp({
    frist,
    logger: (stufe, meldung) => protokoll.push(`${stufe}:${meldung}`),
    schliessen: async () => {
      protokoll.push("pool zu");
      await pool.end();
    },
    danach,
  });
  const server = serve({ fetch: stopp.umschliesse(app.fetch), port: 0, hostname: "127.0.0.1" }) as Server;
  stopp.haengeAn(server);
  offen.push(server);
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  const basis = () => `http://127.0.0.1:${port}`;
  return { stopp, server, basis, protokoll, danach, pool };
}

/** Wartet, bis der Server die Anfrage angenommen hat (der Handler läuft). */
async function bisLaufend(stopp: { laufend: number }) {
  await vi.waitFor(() => expect(stopp.laufend).toBeGreaterThan(0), { timeout: 2_000, interval: 5 });
}

describe("geordneter Stopp der API (#569)", () => {
  it("führt eine laufende Leseanfrage zu Ende und schließt den Pool erst danach", async () => {
    const t = await starte();
    const antwort = fetch(`${t.basis()}/langsam`);
    await bisLaufend(t.stopp);
    const gestoppt = t.stopp.beenden();
    const r = await antwort;
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ wert: 1 });
    await gestoppt;
    expect(t.protokoll.indexOf("antwort")).toBeLessThan(t.protokoll.indexOf("pool zu"));
    expect(t.danach).toHaveBeenCalledOnce();
  });

  it("führt den Handler auch zu Ende, wenn der Client vorher abbricht", async () => {
    const t = await starte();
    const abbruch = new AbortController();
    const antwort = fetch(`${t.basis()}/langsam`, { signal: abbruch.signal }).catch(() => null);
    await bisLaufend(t.stopp);
    abbruch.abort();
    await antwort;
    await t.stopp.beenden();
    // Ohne Zählung des Handlers wäre der Pool schon vor der Abfrage zu („Cannot use a pool after calling end on the pool“).
    expect(t.protokoll.indexOf("antwort")).toBeGreaterThanOrEqual(0);
    expect(t.protokoll.indexOf("antwort")).toBeLessThan(t.protokoll.indexOf("pool zu"));
  });

  it("nimmt nach Beginn des Stopps keine neuen Anfragen an", async () => {
    const t = await starte();
    // Eine Keep-Alive-Verbindung, die vor dem Stopp offen war, bekommt für eine neue Anfrage 503 und `Connection: close`.
    const agent = new (await import("node:http")).Agent({ keepAlive: true, maxSockets: 1 });
    const hole = (pfad: string) =>
      new Promise<{ status: number; verbindung: string | undefined; text: string }>((ok, fehler) => {
        const anfrage = request(`${t.basis()}${pfad}`, { agent }, (antwort) => {
          let text = "";
          antwort.on("data", (teil: Buffer) => (text += teil.toString()));
          antwort.on("end", () => ok({ status: antwort.statusCode ?? 0, verbindung: antwort.headers.connection, text }));
        });
        anfrage.on("error", fehler);
        anfrage.end();
      });
    const langsam = fetch(`${t.basis()}/langsam`);
    await bisLaufend(t.stopp);
    expect((await hole("/schnell")).status).toBe(200);
    const gestoppt = t.stopp.beenden();
    const zweite = await hole("/schnell").catch(() => null);
    // Entweder ist die ruhende Verbindung schon geschlossen (Fehler) oder die Anfrage bekommt 503.
    if (zweite) {
      expect(zweite.status).toBe(503);
      expect(zweite.verbindung).toBe("close");
      expect(JSON.parse(zweite.text)).toMatchObject({ error: { code: "server_stopping" } });
    }
    await expect(fetch(`${t.basis()}/schnell`)).rejects.toThrow();
    expect((await langsam).status).toBe(200);
    await gestoppt;
    agent.destroy();
  });

  it("schließt nach der Frist auch mit hängender Anfrage", async () => {
    const t = await starte(200);
    const haengt = fetch(`${t.basis()}/haengt`).catch(() => "getrennt");
    await bisLaufend(t.stopp);
    const beginn = Date.now();
    await t.stopp.beenden();
    expect(Date.now() - beginn).toBeLessThan(2_000);
    expect(t.protokoll).toContain("warn:Frist für laufende Anfragen abgelaufen");
    expect(t.protokoll).toContain("pool zu");
    expect(await haengt).toBe("getrennt");
  });

  it("ein zweites Signal startet keinen zweiten Stopp", async () => {
    const t = await starte();
    const erster = t.stopp.beenden();
    expect(t.stopp.beenden()).toBe(erster);
    await erster;
    expect(t.protokoll.filter((z) => z === "pool zu")).toHaveLength(1);
    expect(t.danach).toHaveBeenCalledOnce();
  });

  it("liest die Frist aus API_STOPP_FRIST_MS, sonst 20 Sekunden", () => {
    expect(stoppFrist({})).toBe(20_000);
    expect(stoppFrist({ API_STOPP_FRIST_MS: "5000" })).toBe(5_000);
    expect(stoppFrist({ API_STOPP_FRIST_MS: "abc" })).toBe(20_000);
  });
});
