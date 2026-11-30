import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { mailAuftrag, mandantMail, mandantMailRechtliches, type Db } from "@carraway/db";
import { Fachfehler } from "../fehler";
import type { Schluesselring } from "../geheimnis/krypto";
import type { Logger } from "../beobachtung/protokoll";
import { schreibe, type Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { kanalFuer, mailFehlt, type Kanal, type MailKontext } from "./kanaele";
export type { MailKontext } from "./kanaele";
import { ADRESSE } from "./konfiguration";
import { MailFehler, type Mailer } from "./mailer";
import { STANDARD_ANZEIGENAME, type Rahmen } from "./rahmen";
import { rendereVorlage, type Sprache, type Vorlage, type VorlagenParameter } from "./vorlagen";

/**
 * Ausgangskorb für Mails (Muster wie der Korb der Snapshots): Die Zeile `mail_auftrag` entsteht in der Transaktion der Fachaktion, der Worker
 * (`verarbeiteMailAuftraege`) versendet. Damit geht keine Mail verloren, wenn der Prozess zwischen Aktion und Versand stirbt, und es wird
 * keine Mail für eine zurückgerollte Aktion gesendet. Ein Auftrag wird erst übernommen (kurze Transaktion), dann außerhalb jeder
 * Transaktion gesendet, dann abgeschlossen; so hält kein Sperr- oder Zeitlimit der Datenbank einen SMTP-Aufruf fest.
 */

declare module "hono" {
  interface ContextVariableMap {
    mail?: MailKontext;
  }
}

export const MAX_VERSUCHE = 5;
/** Wartezeit bis zum nächsten Versuch nach dem n-ten Fehlschlag (Minuten). */
export const WARTEZEIT_MINUTEN = [1, 5, 30, 120];
const SPERRE_MS = 5 * 60_000;
/** Die Datenbank schreibt Zeitpunkte mit Mikrosekunden, JavaScript mit Millisekunden: ohne Spielraum wäre ein eben angelegter Auftrag "noch nicht fällig". */
const TOLERANZ_MS = 1000;

export interface MailEingabe<V extends Vorlage> {
  an: string;
  sprache: Sprache;
  vorlage: V;
  parameter: VorlagenParameter[V];
  bezug?: { art: string; id: string };
}

/** Prüft, dass Versand und Verschlüsselung eingerichtet sind; sonst 409 `mail_not_configured`. */
export function verlangeMail(kontext: MailKontext | undefined): asserts kontext is MailKontext & { ring: Schluesselring } {
  if (!kontext?.ring) throw mailFehlt();
}

/**
 * Rahmen einer Mail je Kanal: Der Betreiberkanal trägt Anzeigename und Rechtsverweise des Betreibers. Der Mandantenkanal trägt den Anzeigenamen des
 * Mandantenzugangs (ohne eigenen Zugang den des genutzten Transports) und nur die Verweise, die der Mandant selbst eingetragen hat, nie die des Betreibers.
 */
export async function rahmenFuer(tx: Tx, kontext: MailKontext, kanal: Kanal): Promise<Rahmen> {
  if (kanal === "betreiber") return { name: kontext.konfig?.absenderName || STANDARD_ANZEIGENAME, rechtliches: kontext.rechtlich ?? {} };
  const [m] = await tx.select({ name: mandantMail.absenderName }).from(mandantMail);
  const [r] = await tx.select().from(mandantMailRechtliches);
  return {
    name: (m ? m.name : kontext.konfig?.absenderName) || STANDARD_ANZEIGENAME,
    rechtliches: { impressum: r?.impressumUrl ?? undefined, datenschutz: r?.datenschutzUrl ?? undefined, zeile: r?.zeile ?? undefined },
  };
}

/** Legt einen Auftrag im Ausgangskorb an (in der Transaktion des Aufrufers) und gibt seine ID zurück. */
export async function legeMailAn<V extends Vorlage>(tx: Tx, protokoll: Protokollant, kontext: MailKontext | undefined, e: MailEingabe<V>): Promise<string> {
  verlangeMail(kontext);
  const kanal = await kanalFuer(tx, kontext, e.vorlage);
  const an = e.an.trim();
  if (!ADRESSE.test(an) || an.length > 254) throw new Fachfehler(400, "mail_address_invalid", "The email address is invalid.");
  const gerendert = rendereVorlage(e.vorlage, e.sprache, e.parameter, await rahmenFuer(tx, kontext, kanal));
  const id = randomUUID();
  const inhalt = kontext.ring.verschluessele(JSON.stringify({ text: gerendert.text, html: gerendert.html }), `mail_auftrag:${id}`);
  await tx.insert(mailAuftrag).values({
    id,
    kanal,
    empfaenger: an,
    sprache: e.sprache,
    vorlage: e.vorlage,
    betreff: gerendert.betreff,
    bezugArt: e.bezug?.art ?? null,
    bezugId: e.bezug?.id ?? null,
    inhaltVerschluesselt: inhalt,
    erstelltVon: protokoll.akteur,
  });
  await protokoll("anlegen", "mail_auftrag", id, null, { kanal, empfaenger: an, vorlage: e.vorlage, bezugArt: e.bezug?.art ?? null, bezugId: e.bezug?.id ?? null });
  return id;
}

export interface VerarbeitungsOptionen {
  mailer: Mailer | ((kanal: Kanal) => Promise<Mailer>);
  limitProDomaene?: number;
  ring: Schluesselring;
  limitProStunde: number;
  /** Zeitquelle (Tests). */
  jetzt?: () => Date;
  logger?: Logger;
  /** Höchstzahl je Durchlauf (Standard 20). */
  max?: number;
  /** Gesendete und fehlgeschlagene Aufträge werden nach so vielen Tagen gelöscht (Standard 90). */
  aufbewahrungTage?: number;
}

export interface VerarbeitungsErgebnis {
  gesendet: number;
  wiederholt: number;
  fehlgeschlagen: number;
  /** Aufträge, die wegen des Stundenlimits liegen blieben. */
  begrenzt: boolean;
}

type Uebernommen = {
  kanal: Kanal;
  id: string;
  empfaenger: string;
  vorlage: string;
  bezug_art: string | null;
  bezug_id: string | null;
  betreff: string;
  inhalt_verschluesselt: string | null;
  versuche: number;
};

/** Sendet fällige Aufträge: Stundenlimit je Installation, Wiederholung mit Wartezeit, endgültiges Fehlschlagen nach `MAX_VERSUCHE`. */
export async function verarbeiteMailAuftraege(db: Db, opt: VerarbeitungsOptionen): Promise<VerarbeitungsErgebnis> {
  const jetzt = opt.jetzt ?? (() => new Date());
  const ergebnis: VerarbeitungsErgebnis = { gesendet: 0, wiederholt: 0, fehlgeschlagen: 0, begrenzt: false };
  // Aufbewahrung: abgeschlossene Aufträge (ohne Inhalt) verschwinden nach 90 Tagen; das Änderungsprotokoll bleibt.
  const grenze = new Date(jetzt().getTime() - (opt.aufbewahrungTage ?? 90) * 86_400_000);
  await schreibe(db, "system", (tx) => tx.execute(sql`DELETE FROM mail_auftrag WHERE status <> 'wartend' AND erstellt_am < ${grenze.toISOString()}`));
  const stundeZuvor = new Date(jetzt().getTime() - 3_600_000);
  // Die Reservierung zählt auch laufende SMTP-Aufrufe. Die kurze Sperre serialisiert
  // die Budgetvergabe mehrerer Worker, während SMTP außerhalb der Transaktion läuft.
  for (let n = 0; n < (opt.max ?? 20); n++) {
    const start = jetzt();
    const a = await schreibe(db, "system", async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('mail_auftrag:stundenlimit'))`);
      const faellig = sql`status = 'wartend' AND naechster_versuch_am <= ${new Date(start.getTime() + TOLERANZ_MS).toISOString()}
        AND (gesperrt_bis IS NULL OR gesperrt_bis < ${start.toISOString()})`;
      const { rows } = await tx.execute<Uebernommen>(sql`
        WITH belegt AS MATERIALIZED (
          SELECT kanal, lower(split_part(empfaenger, '@', 2)) AS domaene FROM mail_auftrag
          WHERE gesendet_am > ${stundeZuvor.toISOString()} OR gesperrt_bis >= ${start.toISOString()}
          UNION ALL
          SELECT (nachher->>'kanal')::mail_kanal, nachher->>'domaene' FROM aenderung
          WHERE am > ${stundeZuvor.toISOString()} AND tabelle = 'mail_auftrag' AND aktion IN ('fehlgeschlagen', 'wiederholen')
            AND nachher ? 'domaene'
        ), kandidat AS (
          SELECT id FROM mail_auftrag m WHERE ${faellig}
          AND (SELECT count(*) FROM belegt b WHERE b.kanal = m.kanal) < ${opt.limitProStunde}
          AND (SELECT count(*) FROM belegt b WHERE b.kanal = m.kanal
            AND b.domaene = lower(split_part(m.empfaenger, '@', 2))) < ${opt.limitProDomaene ?? 50}
          ORDER BY naechster_versuch_am, erstellt_am, id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE mail_auftrag SET gesperrt_bis = ${new Date(start.getTime() + SPERRE_MS).toISOString()}, versuche = versuche + 1
        FROM kandidat WHERE mail_auftrag.id = kandidat.id RETURNING mail_auftrag.*`);
      if (!rows.length) ergebnis.begrenzt = Boolean((await tx.execute(sql`SELECT FROM mail_auftrag WHERE ${faellig} LIMIT 1`)).rowCount);
      return rows[0];
    });
    if (!a) break;
    let fehler: MailFehler | null = null;
    try {
      if (!a.inhalt_verschluesselt) throw new MailFehler("INHALT_FEHLT", true);
      let inhalt: { text: string; html: string };
      try {
        inhalt = JSON.parse(opt.ring.entschluessele(a.inhalt_verschluesselt, `mail_auftrag:${a.id}`)) as { text: string; html: string };
      } catch {
        throw new MailFehler("GEHEIMNIS_FEHLER", true);
      }
      if (a.kanal === "betreiber" || a.vorlage === "passwort_zuruecksetzen") {
        const admin = ["einladung", "administrator_einladung", "betreiber_mitteilung", "betreiber_testmail"].includes(a.vorlage);
        if ((!admin && a.vorlage !== "passwort_zuruecksetzen") || !(await db.execute(sql`SELECT FROM benutzer
          WHERE id::text = ${a.bezug_id} AND lower(email) = lower(${a.empfaenger}) AND aktiv AND NOT technisch
          AND (NOT ${admin} OR global_verwalter)`)).rowCount) throw new MailFehler("EMPFAENGER_UNZULAESSIG", true);
      }
      const mailer = typeof opt.mailer === "function" ? await opt.mailer(a.kanal) : opt.mailer;
      await mailer.senden({ an: a.empfaenger, betreff: a.betreff, text: inhalt.text, html: inhalt.html });
    } catch (e) {
      fehler = e instanceof MailFehler ? e : new MailFehler("SENDEN_FEHLGESCHLAGEN", false);
      // Nur Code und Klasse in den Log: Fehlertexte von SMTP-Servern und Anbietern können Adressen oder Inhalte enthalten.
      opt.logger?.("warn", "Mail nicht gesendet", { auftragId: a.id, code: fehler.code, versuche: a.versuche, ...(e instanceof MailFehler ? {} : { fehlerArt: e instanceof Error ? e.name : typeof e }) });
    }
    const bezug = { bezugArt: a.bezug_art, bezugId: a.bezug_id };
    const budget = { kanal: a.kanal, domaene: a.empfaenger.split("@")[1]?.toLowerCase() };
    if (!fehler) {
      await schreibe(db, "system", async (tx, protokoll) => {
        await tx.execute(sql`UPDATE mail_auftrag SET status = 'gesendet', gesendet_am = ${jetzt().toISOString()}, inhalt_verschluesselt = NULL, gesperrt_bis = NULL, letzter_fehler = NULL WHERE id = ${a.id}`);
        await protokoll("gesendet", "mail_auftrag", a.id, null, { empfaenger: a.empfaenger, vorlage: a.vorlage, ...bezug, versuche: a.versuche });
      });
      ergebnis.gesendet++;
    } else if (fehler.dauerhaft || a.versuche >= MAX_VERSUCHE) {
      await schreibe(db, "system", async (tx, protokoll) => {
        await tx.execute(sql`UPDATE mail_auftrag SET status = 'fehlgeschlagen', inhalt_verschluesselt = NULL, gesperrt_bis = NULL, letzter_fehler = ${fehler!.code} WHERE id = ${a.id}`);
        await protokoll("fehlgeschlagen", "mail_auftrag", a.id, null, { ...budget, empfaenger: a.empfaenger, vorlage: a.vorlage, ...bezug, versuche: a.versuche, fehler: fehler!.code });
      });
      ergebnis.fehlgeschlagen++;
    } else {
      const warte = WARTEZEIT_MINUTEN[Math.min(a.versuche - 1, WARTEZEIT_MINUTEN.length - 1)]!;
      await schreibe(db, "system", async (tx, protokoll) => {
        await protokoll("wiederholen", "mail_auftrag", a.id, null, { ...budget, versuche: a.versuche, fehler: fehler!.code });
        await tx.execute(sql`UPDATE mail_auftrag SET gesperrt_bis = NULL, letzter_fehler = ${fehler!.code}, naechster_versuch_am = ${new Date(jetzt().getTime() + warte * 60_000).toISOString()} WHERE id = ${a.id}`);
      });
      ergebnis.wiederholt++;
    }
  }
  return ergebnis;
}
