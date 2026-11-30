import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { einrichtungZustand, type Db } from "@carraway/db";
import { aktuellerAkteur } from "../anmeldung/akteur";
import { leseEinrichtung, type ModulSchrittQuelle } from "../einrichtung/schritte";
import { pruefe } from "../pruefung";
import { schreibe } from "../schreiben";
import { lese } from "../zeitlimit";

/**
 * Einrichtungsliste für Verwalter (nur globale Verwalter, siehe Rechtetabelle): Status der Schritte aus den Daten des Mandanten und die Anzeige
 * je Person (später erinnern, schließen, wieder öffnen, Willkommen gesehen). Der Fortschritt gilt je Mandant, die Anzeige je Person.
 */

/** „Später erinnern“ blendet die Liste so lange aus. */
export const ERINNERUNG_TAGE = 3;

const aktion = z.strictObject({ action: z.enum(["snooze", "close", "reopen", "welcome_seen"]) });

export function onboardingRouten(db: Db, module: readonly ModulSchrittQuelle[]) {
  const anzeige = async (benutzerId: string) => {
    const [z] = await lese(db, (tx) => tx.select().from(einrichtungZustand).where(eq(einrichtungZustand.benutzerId, benutzerId)));
    return { hiddenUntil: z?.ausgeblendetBis?.toISOString() ?? null, closed: z?.geschlossen ?? false, welcomeSeen: z?.willkommenGesehen ?? false };
  };
  return new Hono()
    .get("/status", async (c) => {
      const { id } = aktuellerAkteur(c);
      const stand = await lese(db, (tx) => leseEinrichtung(tx, id, module));
      return c.json({ ...stand, preferences: await anzeige(id) }, 200);
    })
    .put("/preferences", pruefe("json", aktion), async (c) => {
      const { id } = aktuellerAkteur(c);
      const { action } = c.req.valid("json");
      const werte = action === "snooze" ? { ausgeblendetBis: new Date(Date.now() + ERINNERUNG_TAGE * 86_400_000) }
        : action === "close" ? { geschlossen: true }
        : action === "reopen" ? { geschlossen: false, ausgeblendetBis: null }
        : { willkommenGesehen: true };
      await schreibe(db, c, (tx) => tx.insert(einrichtungZustand).values({ benutzerId: id, ...werte })
        .onConflictDoUpdate({ target: einrichtungZustand.benutzerId, set: { ...werte, aktualisiertAm: new Date() } }));
      return c.json(await anzeige(id), 200);
    });
}
