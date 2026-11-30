import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { mailAuftrag, mandantMail, mandantMailRechtliches } from "@carraway/db";
import { Schluesselring } from "../geheimnis/krypto";
import { legeMailAn } from "../mail/auftraege";
import { schreibe } from "../schreiben";
import { leeren, oeffneTestdb } from "./hilfen";

/** Der Rahmen folgt dem Kanal: Betreibermails tragen Name und Verweise des Betreibers, Mandantenmails nur die eigenen Angaben des Mandanten. */

const { db, pool } = oeffneTestdb();
const ring = new Schluesselring(randomBytes(32));
const betreiber = { host: "betreiber.example.org", absender: "betrieb@example.org", port: 465, tls: "tls" as const, limitProStunde: 200, absenderName: "Beispiel Betrieb" };
const kontext = { konfig: betreiber, ring, rueckfall: true, appBasis: "https://test.example.org",
  rechtlich: { impressum: "https://betreiber.example.org/impressum", datenschutz: "https://betreiber.example.org/datenschutz", zeile: "Beispiel Betrieb GmbH, Beispielstadt" } };

async function legeAn(vorlage: "testmail" | "betreiber_testmail") {
  const id = await schreibe(db, "system", (tx, protokoll) => legeMailAn(tx, protokoll, kontext, { an: "a@example.org", sprache: "de", vorlage, parameter: {} }));
  const [z] = await db.select().from(mailAuftrag);
  expect(z!.id).toBe(id);
  return JSON.parse(ring.entschluessele(z!.inhaltVerschluesselt!, `mail_auftrag:${id}`)) as { text: string; html: string };
}

beforeEach(() => leeren(db));
afterAll(() => pool.end());

it("Betreibermails tragen Anzeigename und Rechtsverweise des Betreibers", async () => {
  const m = await legeAn("betreiber_testmail");
  expect(m.text).toContain("von Beispiel Betrieb über Carraway");
  expect(m.text).toContain("Impressum: https://betreiber.example.org/impressum");
  expect(m.html).toContain('href="https://betreiber.example.org/datenschutz"');
  expect(m.text).toContain("Beispiel Betrieb GmbH, Beispielstadt");
});

it("Mandantenmails ohne eigene Angaben nennen weder Verweise noch Zeile des Betreibers", async () => {
  const m = await legeAn("testmail");
  expect(m.text).not.toMatch(/Impressum|Datenschutz|betreiber\.example\.org\/|Beispielstadt/);
  expect(m.html).not.toContain("href=");
});

it("Mandantenmails tragen den Anzeigenamen des Mandantenzugangs und die eigenen Verweise", async () => {
  await db.insert(mandantMail).values({ ...betreiber, host: "mandant.example.org", absenderName: "Muster Verwaltung" });
  await db.insert(mandantMailRechtliches).values({ impressumUrl: "https://mandant.example.org/impressum", datenschutzUrl: null, zeile: "Musterfonds-Verwaltung" });
  const m = await legeAn("testmail");
  expect(m.text).toContain("von Muster Verwaltung über Carraway");
  expect(m.text).toContain("Impressum: https://mandant.example.org/impressum");
  expect(m.text).not.toContain("Datenschutz:");
  expect(m.text).toContain("Musterfonds-Verwaltung");
  expect(m.text).not.toContain("Beispiel Betrieb");
});

it("ein Mandantenzugang ohne Anzeigenamen heißt Carraway, nicht wie der Betreiber", async () => {
  await db.insert(mandantMail).values({ ...betreiber, host: "mandant.example.org", absenderName: null });
  const m = await legeAn("testmail");
  expect(m.text).toContain("Diese Nachricht wurde automatisch von Carraway versendet");
});

it("die Datenbank lehnt Verweise ohne https ab", async () => {
  await expect(db.insert(mandantMailRechtliches).values({ impressumUrl: "http://mandant.example.org/impressum" })).rejects.toThrow();
});
