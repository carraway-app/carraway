import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import * as s from "@carraway/db";
import { Schluesselring } from "../geheimnis/krypto";
import type { MailKonfiguration } from "../mail/konfiguration";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { grundbestand, ID } from "./hilfen-instrumente";

/** Einrichtungsliste für Verwalter: Rechte, Zustände aus den Daten, Anzeige je Person. Alle Daten sind erfunden. */

const { db, pool } = oeffneTestdb();
const ring = new Schluesselring(randomBytes(32));
const MAIL: MailKonfiguration = { host: "smtp.example.org", port: 25, tls: "keine", absender: "carraway@example.org", limitProStunde: 200 };
const verwalter = person("onb-verwalter", { globalVerwalter: true });
const zweiterVerwalter = person("onb-verwalter-zwei", { globalVerwalter: true });
const bearbeiter = person("onb-bearbeiter", { rollen: { [ID.fonds]: "bearbeiter" } });
const betrachter = person("onb-betrachter", { rollen: { [ID.fonds]: "betrachter" } });
let t: ReturnType<typeof erstelleTestApp>;

const status = async (als: Testperson = verwalter) => json(await t.request("/onboarding/status", { als }));
const schritt = (stand: { steps: { id: string }[] }, id: string) => stand.steps.find((x) => x.id === id) as { id: string; state: string; reason?: string; optional: boolean };
const anzeige = (aktion: string, als: Testperson = verwalter) =>
  t.request("/onboarding/preferences", { method: "PUT", als, headers: { "content-type": "application/json" }, body: JSON.stringify({ action: aktion }) });

beforeAll(() => {
  t = erstelleTestApp(db, { mail: MAIL, schluessel: ring });
});
beforeEach(async () => {
  await leeren(db);
  await legePersonAn(db, verwalter);
  await db.execute(sql`DELETE FROM benutzer WHERE email <> ${verwalter.email}`);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Rechte", () => {
  it("nur globale Verwalter sehen die Liste; andere Rollen und Anonyme nicht", async () => {
    await grundbestand(db);
    await legePersonAn(db, verwalter);
    for (const als of [bearbeiter, betrachter]) {
      await legePersonAn(db, als);
      expect((await t.request("/onboarding/status", { als })).status).toBe(403);
      expect((await anzeige("snooze", als)).status).toBe(403);
    }
    expect((await t.request("/onboarding/status", { als: null })).status).toBe(401);
    expect((await t.request("/onboarding/status", { als: verwalter })).status).toBe(200);
  });
});

describe("Zustand aus den Daten", () => {
  it("ein neuer Mandant steht bei 0 von 5 mit gesperrten Folgeschritten und Grund", async () => {
    const stand = await status();
    expect(stand).toMatchObject({ done: 0, total: 5, firstFundId: null });
    expect(stand.steps.map((x: { id: string }) => x.id)).toEqual(["mail", "fund", "investment", "users", "roles", "import", "report"]);
    expect(schritt(stand, "mail")).toMatchObject({ state: "open", optional: false });
    expect(schritt(stand, "fund")).toMatchObject({ state: "open" });
    expect(schritt(stand, "investment")).toMatchObject({ state: "unavailable", reason: "needs_fund" });
    // Einladungen gehen auch per vertraulichem Link: Ohne Mailserver ist das ein Hinweis, keine Sperre.
    expect(schritt(stand, "users")).toMatchObject({ state: "open", reason: "mail_missing" });
    expect(schritt(stand, "roles")).toMatchObject({ state: "unavailable", reason: "needs_fund" });
    expect(schritt(stand, "report")).toMatchObject({ state: "unavailable", reason: "needs_fund", optional: true });
    expect(stand.preferences).toEqual({ hiddenUntil: null, closed: false, welcomeSeen: false });
  });

  it("Mailkanal gilt erst mit eigenem Zugang und gesendeter Testmail als erledigt", async () => {
    await db.insert(s.mandantMail).values({ host: "mandant.example.org", port: 587, tls: "starttls", absender: "post@example.org" });
    let stand = await status();
    expect(schritt(stand, "mail")).toMatchObject({ state: "open", reason: "mail_untested" });
    expect(schritt(stand, "users").reason).toBeUndefined();
    await db.insert(s.mailAuftrag).values({ kanal: "mandant", empfaenger: "a@example.org", vorlage: "testmail", betreff: "Test", status: "wartend", erstelltVon: "system" });
    expect(schritt(await status(), "mail").state).toBe("open");
    await db.update(s.mailAuftrag).set({ status: "gesendet", gesendetAm: new Date() });
    stand = await status();
    expect(schritt(stand, "mail").state).toBe("done");
    expect(stand.done).toBe(1);
  });

  it("Fonds, Beteiligung, Benutzer und Rollen werden nach jeder Datenänderung erkannt", async () => {
    await grundbestand(db);
    await legePersonAn(db, verwalter);
    let stand = await status();
    expect(schritt(stand, "fund").state).toBe("done");
    expect(schritt(stand, "investment").state).toBe("done");
    expect(schritt(stand, "roles")).toMatchObject({ state: "unavailable", reason: "needs_users" });
    expect(stand.firstFundId).toBe(ID.fonds);
    await db.delete(s.fondsrolle);
    const anderer = await legePersonAn(db, betrachter);
    await db.delete(s.fondsrolle);
    stand = await status();
    expect(schritt(stand, "users").state).toBe("done");
    expect(schritt(stand, "roles")).toMatchObject({ state: "open" });
    await db.insert(s.fondsrolle).values({ benutzerId: anderer, fondsId: ID.fonds, rolle: "betrachter" });
    stand = await status();
    expect(schritt(stand, "roles").state).toBe("done");
    expect(stand).toMatchObject({ done: 4, total: 5 });
  });

  it("technische Benutzer zählen nicht als eingeladene Personen", async () => {
    await db.insert(s.benutzer).values({ name: "Schlüssel", email: "schluessel@example.org", technisch: true });
    expect(schritt(await status(), "users").state).toBe("open");
  });

  it("Import und Bericht sind optional und zählen nicht zur Gesamtzahl", async () => {
    await grundbestand(db);
    await legePersonAn(db, verwalter);
    const stand = await status();
    expect(schritt(stand, "import")).toMatchObject({ state: "open", optional: true });
    expect(schritt(stand, "report")).toMatchObject({ state: "open", optional: true });
    expect(stand.total).toBe(5);
  });
});

describe("Anzeige je Person", () => {
  it("später erinnern, schließen, wieder öffnen und Willkommen gesehen gelten nur für die eigene Person", async () => {
    await legePersonAn(db, zweiterVerwalter);
    const snooze = await json(await anzeige("snooze"));
    expect(new Date(snooze.hiddenUntil).getTime()).toBeGreaterThan(Date.now() + 2 * 86_400_000);
    expect(snooze).toMatchObject({ closed: false, welcomeSeen: false });
    expect(await json(await anzeige("close"))).toMatchObject({ closed: true });
    expect(await json(await anzeige("welcome_seen"))).toMatchObject({ closed: true, welcomeSeen: true });
    expect((await status(zweiterVerwalter)).preferences).toEqual({ hiddenUntil: null, closed: false, welcomeSeen: false });
    expect(await json(await anzeige("reopen"))).toEqual({ hiddenUntil: null, closed: false, welcomeSeen: true });
    expect((await status()).preferences).toMatchObject({ closed: false, hiddenUntil: null, welcomeSeen: true });
  });

  it("lehnt unbekannte Aktionen und zusätzliche Felder ab", async () => {
    expect((await anzeige("loeschen")).status).toBe(400);
    const r = await t.request("/onboarding/preferences", { method: "PUT", als: verwalter, headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "close", fremd: 1 }) });
    expect(r.status).toBe(400);
  });
});
