import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aktuellerAkteur } from "../anmeldung/akteur";
import type { ApiErweiterung } from "../erweiterung";
import { regel } from "../rechte/tabelle";
import { fonds } from "@carraway/db";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legePersonAn, person, TESTORIGIN } from "./hilfen-auth";

/**
 * Der Kern kennt Token von Erweiterungen nur über den Erweiterungspunkt `bearerPruefer`: Die Erweiterung nennt die Person und den Umfang, die Rechte
 * bestimmt der Kern. So ein Token gilt nur am Leseprotokoll und in internen Aufrufen des Servers, nie direkt an anderen Routen. Dieser Test braucht kein `ee/`.
 */
const { db, pool } = oeffneTestdb();
const anna = person("erweiterungstoken-anna", { rollen: {} });
let annaId = "";
let umfang: "lesen" | "schreiben" = "lesen";

const erweiterung: ApiErweiterung = {
  name: "test-token",
  interneAufrufe: true,
  bearerPruefer: () => ({
    praefix: "cwt_",
    pruefe: async (token) => (token === "cwt_gueltig" ? { benutzerId: annaId, umfang, verbindungId: "00000000-0000-4000-8000-000000000001" } : null),
    herausforderung: (c, gesendet) => (new URL(c.req.url).pathname === "/api/v1/transport" ? `Bearer realm="test"${gesendet ? ', error="invalid_token"' : ""}` : null),
  }),
  wurzelRouten: () => new Hono().get("/.well-known/test", (c) => c.json({ ok: true })),
  routen: (k) => new Hono()
    .post("/transport", async (c) => {
      // Der Aufruf, den ein Werkzeug des Servers an die eigene App stellt.
      const innen = await k.apiAnfrage(new Request(c.req.query("fremd") ? "http://localhost/api/v1/fremd-aufruf" : "http://localhost/api/v1/innen", { method: c.req.query("methode") ?? "GET", headers: { authorization: c.req.header("authorization")! } }));
      return c.json({ als: aktuellerAkteur(c).quelle, status: innen.status, innen: innen.ok ? await innen.json() : null });
    })
    .get("/innen", (c) => c.json({ umfang: aktuellerAkteur(c).mcpUmfang }))
    .patch("/innen", (c) => c.json({ geschrieben: true }))
    .get("/nur-mensch", (c) => c.json({})),
  regeln: [
    regel("POST", "/transport", "betrachter", [], { bereich: "allgemein", leseTransport: true }),
    regel("GET", "/innen", "betrachter", [], { bereich: "allgemein" }),
    regel("PATCH", "/innen", "betrachter", [], { bereich: "allgemein" }),
    regel("GET", "/nur-mensch", "betrachter", [], { bereich: "allgemein", nurMensch: true }),
  ],
};
/** Eine andere Erweiterung ohne `interneAufrufe`: Ihr `apiAnfrage`-Aufruf mit dem Token wird abgewiesen. */
const fremdeErweiterung: ApiErweiterung = {
  name: "fremd",
  routen: (k) => new Hono().post("/fremd-aufruf", async (c) => {
    const innen = await k.apiAnfrage(new Request("http://localhost/api/v1/innen", { headers: { authorization: "Bearer cwt_gueltig" } }));
    return c.json({ status: innen.status });
  }),
  regeln: [{ methode: "POST", muster: "/fremd-aufruf", zugriff: "angemeldet" }],
};
const t = erstelleTestApp(db, { erweiterungen: [erweiterung, fremdeErweiterung] });
const mit = (pfad: string, init: RequestInit = {}, token = "cwt_gueltig") => t.app.request(`${TESTORIGIN}/api/v1${pfad}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } });

beforeAll(async () => {
  await leeren(db);
  const [f] = await db.insert(fonds).values({ name: "Testfonds Token", kurzname: "TT", vintage: 2024, zeichnungskapital: "1000.00" }).returning({ id: fonds.id });
  annaId = await legePersonAn(db, { ...anna, rollen: { [f!.id]: "verwalter" } });
});
afterAll(async () => { await leeren(db); await pool.end(); });

describe("Token einer Erweiterung", () => {
  it("meldet Routen am Wurzelverzeichnis an, auch wenn die Oberfläche ausgeliefert wird", async () => {
    expect(await json(await t.app.request(`${TESTORIGIN}/.well-known/test`))).toEqual({ ok: true });
    const verzeichnis = mkdtempSync(join(tmpdir(), "cw-web-"));
    writeFileSync(join(verzeichnis, "index.html"), "<!doctype html><title>App</title>");
    try {
      const mitOberflaeche = erstelleTestApp(db, { erweiterungen: [erweiterung], webVerzeichnis: verzeichnis });
      const antwort = await mitOberflaeche.app.request(`${TESTORIGIN}/.well-known/test`);
      expect(antwort.headers.get("content-type")).toContain("application/json");
      expect(await antwort.json()).toEqual({ ok: true });
      // Andere Pfade ohne Route bekommen weiter die Oberfläche.
      expect(await (await mitOberflaeche.app.request(`${TESTORIGIN}/oauth/consent`)).text()).toContain("<title>App</title>");
    } finally {
      rmSync(verzeichnis, { recursive: true, force: true });
    }
  });

  it("gilt nur am Leseprotokoll und in dessen internen Aufrufen, nie direkt an anderen Routen", async () => {
    for (const [methode, pfad] of [["GET", "/innen"], ["GET", "/me"], ["GET", "/funds"], ["PATCH", "/innen"], ["GET", "/nur-mensch"]] as const) {
      expect((await mit(pfad, { method: methode })).status, `${methode} ${pfad}`).toBe(403);
    }
    // Am Leseprotokoll gilt es als Person mit dem Umfang des Tokens; der interne Aufruf liest mit.
    const lesen = await json(await mit("/transport", { method: "POST" }));
    expect(lesen).toEqual({ als: "erweiterungstoken", status: 200, innen: { umfang: "lesen" } });
    // Schreibende interne Aufrufe nur mit dem Umfang `schreiben`.
    expect((await json(await mit("/transport?methode=PATCH", { method: "POST" }))).status).toBe(403);
    umfang = "schreiben";
    expect((await json(await mit("/transport?methode=PATCH", { method: "POST" }))).status).toBe(200);
    expect(await json(await mit("/transport?fremd=1&methode=POST", { method: "POST" }))).toMatchObject({ status: 200, innen: { status: 403 } });
    umfang = "lesen";
    // Rollen werden bei jedem Aufruf gelesen: Ohne Rolle gibt es keinen Zugang mehr.
    await db.execute(sql`DELETE FROM fondsrolle`);
    expect((await mit("/transport", { method: "POST" })).status).toBe(403);
  });

  it("gilt nicht im Aufruf einer anderen Erweiterung ohne interne Aufrufe", async () => {
    const antwort = await t.requestApi("/fremd-aufruf", { method: "POST", als: anna });
    expect(await json(antwort)).toEqual({ status: 403 });
  });

  it("antwortet 401 mit dem Hinweis der Erweiterung, wenn das Token nicht gilt", async () => {
    const ohne = await t.app.request(`${TESTORIGIN}/api/v1/transport`, { method: "POST" });
    expect(ohne.status).toBe(401);
    expect(ohne.headers.get("www-authenticate")).toBe('Bearer realm="test"');
    const falsch = await mit("/transport", { method: "POST" }, "cwt_falsch");
    expect(falsch.status).toBe(401);
    expect(falsch.headers.get("www-authenticate")).toBe('Bearer realm="test", error="invalid_token"');
    expect((await mit("/funds", {}, "cwt_falsch")).headers.get("www-authenticate")).toBeNull();
  });
});
