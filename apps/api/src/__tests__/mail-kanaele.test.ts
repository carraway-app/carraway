import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { mandantMail, mailAuftrag } from "@carraway/db";
import { sql } from "drizzle-orm";
import { Schluesselring } from "../geheimnis/krypto";
import { legeMailAn, verarbeiteMailAuftraege } from "../mail/auftraege";
import { transportFuer } from "../mail/kanaele";
import { FakeMailer } from "../mail/mailer";
import { schreibe } from "../schreiben";
import { leeren, oeffneTestdb } from "./hilfen";

const { db, pool } = oeffneTestdb();
const ring = new Schluesselring(randomBytes(32));
const betreiber = { host: "betreiber.example.org", absender: "betrieb@example.org", port: 465, tls: "tls" as const, limitProStunde: 200 };
const k = { konfig: betreiber, ring, rueckfall: false, appBasis: "https://test.example.org" };
const anfordern = (an: string) => schreibe(db, "system", (tx, protokoll) => legeMailAn(tx, protokoll, k, {
  an, vorlage: "bericht_anforderung", sprache: "de", parameter: { unternehmen: "Beispiel", art: "abschluss",
    periodeBeginn: "2025-01-01", periodeEnde: "2025-12-31", faelligAm: "2026-02-01", erinnerung: 0 },
}));
beforeEach(() => leeren(db));
afterAll(() => pool.end());

it("leitet freie Berichtsadressen nur an den Mandantenserver und weicht bei Fehlern nicht aus", async () => {
  await expect(anfordern("frei@example.org")).rejects.toMatchObject({ code: "mail_not_configured" });
  expect(await db.select().from(mailAuftrag)).toHaveLength(0);
  await db.insert(mandantMail).values({ ...betreiber, host: "mandant.example.org" });
  await anfordern("frei@example.org");
  const mandant = new FakeMailer();
  const lauf = () => verarbeiteMailAuftraege(db, { ring, limitProStunde: 200, mailer: async kanal => {
    const ziel = await transportFuer(db, kanal, k, 200);
    expect(ziel.konfig?.host).toBe("mandant.example.org");
    return mandant;
  } });
  expect(await lauf()).toMatchObject({ gesendet: 1 });
  await anfordern("frei@example.org");
  await db.update(mandantMail).set({ passwortVerschluesselt: "unlesbar" });
  expect(await lauf()).toMatchObject({ gesendet: 0, wiederholt: 1 });
  expect(mandant.gesendet).toHaveLength(1);
});

it("reserviert das Domänenlimit auch bei parallelen Workern und lässt andere Domänen passieren", async () => {
  await db.insert(mandantMail).values(betreiber);
  for (const an of ["a@example.org", "b@EXAMPLE.ORG", "c@example.net"]) await anfordern(an);
  const mailer = new FakeMailer();
  const lauf = () => verarbeiteMailAuftraege(db, { ring, mailer, limitProStunde: 4, limitProDomaene: 1 });
  await Promise.all([lauf(), lauf()]);
  expect(mailer.gesendet).toHaveLength(2);
  expect((await db.execute(sql`SELECT FROM mail_auftrag WHERE status = 'wartend'`)).rowCount).toBe(1);
});
