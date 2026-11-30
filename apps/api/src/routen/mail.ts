import { kontaktJson, pruefeKontakt } from "../kontakte/http";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { mandantMail, mandantMailRechtliches, benutzerEinstellung, mailAuftrag, mailStatus as mailStatusEnum, type Db } from "@carraway/db";
import { aktuellerAkteur } from "../anmeldung/akteur";
import { legeMailAn, verlangeMail } from "../mail/auftraege";
import { gueltigerAbsendername } from "../mail/konfiguration";
import { gueltigeHttpsAdresse, gueltigeRechtszeile } from "../mail/rahmen";
import { passwortAad } from "../mail/kanaele";
import { pruefe } from "../pruefung";
import { Fachfehler } from "../fehler";
import { KEIN_DATENSATZ, schreibe } from "../schreiben";
import { lese } from "../zeitlimit";

/** Mandanten-SMTP, Testmail an die eigene Adresse und Ausgangskorb für menschliche globale Verwalter. */

const listeAbfrage = z.object({ status: z.enum(mailStatusEnum.enumValues).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });

const zugang = z.strictObject({
  host: z.hostname().max(253), port: z.number().int().min(1).max(65535),
  tls: z.enum(["tls", "starttls", "none"]), username: z.string().trim().max(254),
  password: z.string().max(8192).optional(), sender: z.email().max(254),
  senderName: z.string().refine(gueltigerAbsendername),
});

/** Leer heißt: keine Angabe. Der Mandant nennt seine eigenen Verweise; die des Betreibers gelten für seine Mails nicht. */
const verweis = z.string().trim().refine(w => w === "" || gueltigeHttpsAdresse(w));
const rechtliches = z.strictObject({ imprintUrl: verweis, privacyUrl: verweis, line: z.string().trim().refine(gueltigeRechtszeile) });

export function mailRouten(db: Db, umgebung: string, stundenlimit: number) {
  return new Hono()
    .get("/status", async (c) => {
      const k = c.get("mail");
      const { status, zaehler, rechtliches: legal } = await lese(db, async (tx) => {
        const { rows } = await tx.execute<{ wartend: number; fehlgeschlagen: number; letzte_stunde: number }>(sql`
          SELECT count(*) FILTER (WHERE status = 'wartend')::int AS wartend,
                 count(*) FILTER (WHERE status = 'fehlgeschlagen')::int AS fehlgeschlagen,
                 count(*) FILTER (WHERE gesendet_am > now() - interval '1 hour')::int AS letzte_stunde
          FROM mail_auftrag WHERE kanal = 'mandant'`);
        const [m] = await tx.select({ host: mandantMail.host, port: mandantMail.port, tls: mandantMail.tls,
          absender: mandantMail.absender, absenderName: mandantMail.absenderName, benutzer: mandantMail.benutzer }).from(mandantMail);
        const status = m ? { ...m, konfiguriert: true as const, mitAnmeldung: Boolean(m.benutzer), limitProStunde: stundenlimit }
          : { konfiguriert: false as const };
        const [r] = await tx.select().from(mandantMailRechtliches);
        return { status, zaehler: rows[0]!, rechtliches: { imprintUrl: r?.impressumUrl ?? "", privacyUrl: r?.datenschutzUrl ?? "", line: r?.zeile ?? "" } };
      });
      return kontaktJson(
        c,
        { ...status, fallbackAvailable: !status.konfiguriert && Boolean(k?.konfig && k.rueckfall !== false && k.ring), schluesselVorhanden: Boolean(k?.ring), legal, ausgangskorb: { wartend: zaehler.wartend, fehlgeschlagen: zaehler.fehlgeschlagen, gesendetLetzteStunde: zaehler.letzte_stunde } },
        200,
      );
    })
    .put("/configuration", pruefe("json", zugang), async c => {
      const { host, port, tls, username, password, sender, senderName } = c.req.valid("json");
      const ring = c.get("mail")?.ring;
      if (!ring) throw new Fachfehler(503, "secret_missing", "Installation encryption key required.");
      if (tls === "none" && umgebung === "echt") throw new Fachfehler(400, "mail_tls_required", "TLS is required.");
      const transport = tls === "none" ? "keine" : tls;
      await schreibe(db, c, async (tx, protokoll) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('mandant_mail:konfiguration'))`);
        const [alt] = await tx.select().from(mandantMail).for("update");
        // Nur am selben Ziel darf ein bisheriges Passwort weiterverwendet werden.
        const gleich = alt?.host === host && alt.port === port && alt.tls === transport && alt.benutzer === username;
        const geheimnis = !username ? null : password ? ring.verschluessele(password, passwortAad) : gleich ? alt.passwortVerschluesselt : null;
        if ((username && !geheimnis) || (!username && password)) throw new Fachfehler(400, "mail_credentials_required", "Enter matching credentials.");
        const werte: typeof mandantMail.$inferInsert = { host, port, tls: transport, benutzer: username || null, passwortVerschluesselt: geheimnis, absender: sender, absenderName: senderName.trim() || null };
        await tx.insert(mandantMail).values(werte).onConflictDoUpdate({ target: mandantMail.id, set: werte });
        await protokoll("konfigurieren", "mandant_mail", KEIN_DATENSATZ, null, { mitAnmeldung: Boolean(username) });
      });
      return c.body(null, 204);
    })
    /** Eigene Verweise der Fußzeile für Mails des Mandantenkanals; ohne Angabe entfällt die Zeile. */
    .put("/legal", pruefe("json", rechtliches), async c => {
      const { imprintUrl, privacyUrl, line } = c.req.valid("json");
      await schreibe(db, c, async (tx, protokoll) => {
        const werte = { impressumUrl: imprintUrl || null, datenschutzUrl: privacyUrl || null, zeile: line || null };
        await tx.insert(mandantMailRechtliches).values(werte).onConflictDoUpdate({ target: mandantMailRechtliches.id, set: werte });
        await protokoll("konfigurieren", "mandant_mail_rechtliches", KEIN_DATENSATZ, null, { impressum: Boolean(imprintUrl), datenschutz: Boolean(privacyUrl) });
      });
      return c.body(null, 204);
    })
    /** Legt eine Testmail an die Adresse der angemeldeten Person in den Ausgangskorb; der Worker sendet sie. */
    .post("/test", async (c) => {
      const akteur = aktuellerAkteur(c);
      const id = await schreibe(db, c, async (tx, protokoll) => {
        verlangeMail(c.get("mail"));
        const [e] = await tx.select({ sprache: benutzerEinstellung.sprache }).from(benutzerEinstellung).where(eq(benutzerEinstellung.benutzerId, akteur.id));
        return legeMailAn(tx, protokoll, c.get("mail"), { an: akteur.email, sprache: e?.sprache === "en" ? "en" : "de", vorlage: "testmail", parameter: {}, bezug: { art: "testmail", id: akteur.id } });
      });
      return kontaktJson(c, { auftragId: id }, 202);
    })
    /** Ausgangskorb: Status, Versuche und Fehlercode, nie der Inhalt. */
    .get("/jobs", pruefeKontakt("query", listeAbfrage), async (c) => {
      const { status, limit } = c.req.valid("query");
      const zeilen = await lese(db, (tx) =>
        tx
          .select({
            id: mailAuftrag.id,
            empfaenger: mailAuftrag.empfaenger,
            vorlage: mailAuftrag.vorlage,
            betreff: mailAuftrag.betreff,
            bezugArt: mailAuftrag.bezugArt,
            bezugId: mailAuftrag.bezugId,
            status: mailAuftrag.status,
            versuche: mailAuftrag.versuche,
            letzterFehler: mailAuftrag.letzterFehler,
            naechsterVersuchAm: mailAuftrag.naechsterVersuchAm,
            erstelltAm: mailAuftrag.erstelltAm,
            gesendetAm: mailAuftrag.gesendetAm,
          })
          .from(mailAuftrag)
          .where(and(eq(mailAuftrag.kanal, "mandant"), status ? eq(mailAuftrag.status, status) : undefined))
          .orderBy(desc(mailAuftrag.erstelltAm), desc(mailAuftrag.id))
          .limit(limit),
      );
      return kontaktJson(c, { daten: zeilen }, 200);
    });
}
