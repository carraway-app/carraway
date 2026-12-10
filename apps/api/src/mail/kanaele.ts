import { mandantMail, type Db } from "@carraway/db";
import type { Tx } from "../zeitlimit";
import type { Schluesselring } from "../geheimnis/krypto";
import { Fachfehler } from "../fehler";
import type { MailKonfiguration } from "./konfiguration";
import type { Rechtliches } from "./rahmen";
import type { Vorlage } from "./vorlagen";

export type Kanal = "mandant" | "betreiber";
export interface MailKontext {
  /** Transport aus Deployment und Betreiberportal. */
  konfig: MailKonfiguration | undefined;
  rueckfall?: boolean;
  ring: Schluesselring | undefined;
  appBasis: string;
  /** Rechtsverweise des Betreibers für die Fußzeile der Betreibermails (aus `LEGAL_*`). */
  rechtlich?: Rechtliches;
}

const zuordnung = {
  einladung: "mandant", administrator_einladung: "betreiber",
  testmail: "mandant", betreiber_testmail: "betreiber", betreiber_mitteilung: "betreiber",
  kennzahl_abfrage: "mandant", esg_abfrage: "mandant", bericht_anforderung: "mandant",
  lp_mitteilung: "mandant", bericht_freigegeben: "mandant", bewertung_wartet: "mandant", register_ereignis: "mandant",
  passwort_zuruecksetzen: "passwort", unternehmen_anmeldecode: "mandant",
} as const satisfies Record<Vorlage, Kanal | "passwort">;

export const passwortAad = "mandant_mail:1";

export async function eigenerKanal(db: Db | Tx) {
  return (await db.select({ id: mandantMail.id }).from(mandantMail).limit(1)).length > 0;
}

export async function mandantVerfuegbar(db: Db | Tx, k: MailKontext | undefined) {
  return Boolean(k?.ring && ((k.rueckfall !== false && k.konfig) || await eigenerKanal(db)));
}

export const mailFehlt = () => new Fachfehler(409, "mail_not_configured", "Mail sending is not configured.");

export async function kanalFuer(tx: Tx, k: MailKontext, vorlage: Vorlage): Promise<Kanal> {
  const ziel = zuordnung[vorlage];
  if (ziel === "betreiber") {
    if (!k.konfig) throw mailFehlt();
    return ziel;
  }
  if (await eigenerKanal(tx)) return "mandant";
  if (k.konfig && ziel === "passwort") return "betreiber";
  if (k.konfig && k.rueckfall !== false && vorlage !== "einladung") return "mandant";
  throw mailFehlt();
}

/** Ein gespeicherter Zugang hat Vorrang, auch bei einem Fehler beim Entschlüsseln oder Verbinden. */
export async function transportFuer(db: Db, kanal: Kanal, k: MailKontext, limit: number) {
  if (kanal === "betreiber") return { konfig: k.konfig, eigenesZiel: false };
  const [m] = await db.select().from(mandantMail);
  if (!m) return { konfig: k.rueckfall !== false ? k.konfig : undefined, eigenesZiel: false };
  if (!k.ring) throw mailFehlt();
  const konfig: MailKonfiguration = { host: m.host, port: m.port, tls: m.tls, absender: m.absender,
    benutzer: m.benutzer ?? undefined, absenderName: m.absenderName ?? undefined, limitProStunde: limit,
    passwort: m.passwortVerschluesselt ? k.ring.entschluessele(m.passwortVerschluesselt, passwortAad) : undefined };
  return { konfig, eigenesZiel: true };
}
