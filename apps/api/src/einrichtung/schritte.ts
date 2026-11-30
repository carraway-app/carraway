import { sql } from "drizzle-orm";
import type { Tx } from "../zeitlimit";

/**
 * Einrichtungsliste für Verwalter: Der Zustand jedes Schritts wird aus den Daten des Mandanten abgeleitet, nie von Hand abgehakt.
 * Schritte der Hostingmodule kommen über `ApiErweiterung.einrichtungsschritte` dazu; der Kern kennt sie nicht.
 */

export type SchrittZustand = "done" | "open" | "unavailable";
/** Gründe für `unavailable` und Hinweise an offenen Schritten; die Oberfläche übersetzt sie. */
export type SchrittGrund = "needs_fund" | "needs_users" | "mail_missing" | "mail_untested";

export interface Schritt {
  id: string;
  state: SchrittZustand;
  optional: boolean;
  /** Warum der Schritt nicht verfügbar ist (`unavailable`) oder worauf zu achten ist (`open`). */
  reason?: SchrittGrund;
  /** Nur bei Schritten aus Modulen: Texte und Ziel stammen aus dem Modul. */
  module?: { title: { de: string; en: string }; description: { de: string; en: string }; path: string };
}

/** Schritt eines Hostingmoduls (Erweiterung); `done` kommt aus den Daten. */
export interface ModulSchritt {
  id: string;
  title: { de: string; en: string };
  description: { de: string; en: string };
  /** Adresse in der Oberfläche, beginnt mit `/`. */
  path: string;
  done: boolean;
  optional?: boolean;
}

export type ModulSchrittQuelle = (tx: Tx) => Promise<readonly ModulSchritt[]>;

interface Zahlen {
  mandantMail: boolean;
  testmailGesendet: boolean;
  fonds: number;
  beteiligungen: number;
  andereBenutzer: number;
  rollenAnAnderen: number;
  importe: number;
  berichte: number;
  ersterFonds: string | null;
}

async function lade(tx: Tx, benutzerId: string): Promise<Zahlen> {
  const { rows: [z] } = await tx.execute<{
    mandant_mail: boolean; testmail: boolean; fonds: number; beteiligungen: number; andere: number; rollen: number; importe: number; berichte: number; erster: string | null;
  }>(sql`SELECT
    EXISTS (SELECT FROM mandant_mail) AS mandant_mail,
    EXISTS (SELECT FROM mail_auftrag WHERE kanal = 'mandant' AND vorlage = 'testmail' AND status = 'gesendet') AS testmail,
    (SELECT count(*)::int FROM fonds) AS fonds,
    (SELECT count(*)::int FROM beteiligung) AS beteiligungen,
    (SELECT count(*)::int FROM benutzer WHERE id <> ${benutzerId} AND NOT technisch) AS andere,
    (SELECT count(*)::int FROM fondsrolle r JOIN benutzer b ON b.id = r.benutzer_id WHERE b.id <> ${benutzerId} AND NOT b.technisch) AS rollen,
    (SELECT count(*)::int FROM import_lauf WHERE status = 'uebernommen') AS importe,
    (SELECT count(*)::int FROM bericht) AS berichte,
    (SELECT id::text FROM fonds ORDER BY name, id LIMIT 1) AS erster`);
  return { mandantMail: z!.mandant_mail, testmailGesendet: z!.testmail, fonds: z!.fonds, beteiligungen: z!.beteiligungen, andereBenutzer: z!.andere,
    rollenAnAnderen: z!.rollen, importe: z!.importe, berichte: z!.berichte, ersterFonds: z!.erster };
}

/** Schritte des Kerns in der Reihenfolge der Liste. Die Mailsperre ist ein Hinweis, keine Sperre: Einladungen gehen auch per vertraulichem Link. */
export function kernSchritte(z: Zahlen): Schritt[] {
  const fondsFehlt = z.fonds === 0;
  const zustand = (fertig: boolean, grund?: SchrittGrund, sperre?: SchrittGrund): Pick<Schritt, "state" | "reason"> =>
    fertig ? { state: "done" } : sperre ? { state: "unavailable", reason: sperre } : grund ? { state: "open", reason: grund } : { state: "open" };
  const mailFertig = z.mandantMail && z.testmailGesendet;
  return [
    { id: "mail", optional: false, ...zustand(mailFertig, z.mandantMail ? "mail_untested" : undefined) },
    { id: "fund", optional: false, ...zustand(z.fonds > 0) },
    { id: "investment", optional: false, ...zustand(z.beteiligungen > 0, undefined, fondsFehlt ? "needs_fund" : undefined) },
    { id: "users", optional: false, ...zustand(z.andereBenutzer > 0, z.mandantMail ? undefined : "mail_missing") },
    { id: "roles", optional: false, ...zustand(z.rollenAnAnderen > 0, undefined, fondsFehlt ? "needs_fund" : z.andereBenutzer === 0 ? "needs_users" : undefined) },
    { id: "import", optional: true, ...zustand(z.importe > 0) },
    { id: "report", optional: true, ...zustand(z.berichte > 0, undefined, fondsFehlt ? "needs_fund" : undefined) },
  ];
}

export async function leseEinrichtung(tx: Tx, benutzerId: string, module: readonly ModulSchrittQuelle[]) {
  const z = await lade(tx, benutzerId);
  const schritte = kernSchritte(z);
  for (const quelle of module) {
    for (const m of await quelle(tx)) {
      schritte.push({ id: m.id, optional: m.optional ?? true, state: m.done ? "done" : "open", module: { title: m.title, description: m.description, path: m.path } });
    }
  }
  const pflicht = schritte.filter((s) => !s.optional);
  return {
    steps: schritte,
    done: pflicht.filter((s) => s.state === "done").length,
    total: pflicht.length,
    firstFundId: z.ersterFonds,
  };
}
