import { and, eq, gt } from "drizzle-orm";
import type { Context } from "hono";
import { sitzung, verifizierung, type Db } from "@carraway/db";
import type { Auth } from "./auth";

/**
 * Frische Bestätigung der Person für heikle Handlungen (etwa die Zustimmung zu Schreibzugriff eines KI-Clients): Eine Sitzung gilt als frisch, wenn die
 * Anmeldung (Passwort, zweiter Faktor oder Anbieter) höchstens `FRISCH_SEKUNDEN` zurückliegt oder die Person sich in dieser Zeit mit `POST /account/confirm`
 * (Passwort oder Code des zweiten Faktors) erneut ausgewiesen hat. Der Vermerk hängt an der Sitzung (Tabelle `verifizierung`, Kennung mit Sitzungs-ID) und
 * verfällt von selbst; geprüft wird immer serverseitig.
 */
export const FRISCH_SEKUNDEN = 15 * 60;
const KENNUNG = (sitzungId: string) => `frische-bestaetigung:${sitzungId}`;

/** Vermerkt, dass sich die Person mit dieser Sitzung eben ausgewiesen hat. */
export async function merkeBestaetigung(db: Pick<Db, "delete" | "insert">, sitzungId: string): Promise<void> {
  await db.delete(verifizierung).where(eq(verifizierung.identifier, KENNUNG(sitzungId)));
  await db.insert(verifizierung).values({ identifier: KENNUNG(sitzungId), value: sitzungId, expiresAt: new Date(Date.now() + FRISCH_SEKUNDEN * 1000) });
}

/** Ist die Sitzung dieser Anfrage frisch bestätigt? Ohne gültige Sitzung `false`. */
export async function frischBestaetigt(db: Db, auth: Auth, c: Context): Promise<boolean> {
  const daten = await auth.api.getSession({ headers: c.req.raw.headers });
  return daten !== null && sitzungFrischBestaetigt(db, daten.session.id);
}

export async function sitzungFrischBestaetigt(db: Db, sitzungId: string): Promise<boolean> {
  const [zeile] = await db.select({ erstelltAm: sitzung.createdAt, faktorEinrichtung: sitzung.faktorEinrichtung }).from(sitzung).where(eq(sitzung.id, sitzungId));
  if (!zeile) return false;
  if (!zeile.faktorEinrichtung && zeile.erstelltAm.getTime() > Date.now() - FRISCH_SEKUNDEN * 1000) return true;
  const [vermerk] = await db.select({ id: verifizierung.id }).from(verifizierung)
    .where(and(eq(verifizierung.identifier, KENNUNG(sitzungId)), gt(verifizierung.expiresAt, new Date())));
  return vermerk !== undefined;
}
