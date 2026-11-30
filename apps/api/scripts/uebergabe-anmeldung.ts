import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { erstelleDb, zweiFaktor } from "@carraway/db";
import { verlangeDatenbankUrl } from "@carraway/db/schutz";

const quelle = process.env.SOURCE_BETTER_AUTH_SECRET;
const ziel = process.env.BETTER_AUTH_SECRET;
if (!quelle || !ziel || ziel.length < 32 || quelle === ziel) {
  throw new Error("Set SOURCE_BETTER_AUTH_SECRET and a distinct BETTER_AUTH_SECRET of at least 32 characters.");
}

const { db, pool } = erstelleDb(verlangeDatenbankUrl(["HANDOVER_DATABASE_URL"], "Authentication handover"));
const entschluesseln = (key: string, faktor: { secret: string; backupCodes: string }) =>
  Promise.all([
    symmetricDecrypt({ key, data: faktor.secret }),
    symmetricDecrypt({ key, data: faktor.backupCodes }),
  ]);

try {
  const ergebnis = await db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE zwei_faktor IN SHARE ROW EXCLUSIVE MODE`);
    const faktoren = await tx.select({ id: zweiFaktor.id, secret: zweiFaktor.secret, backupCodes: zweiFaktor.backupCodes }).from(zweiFaktor);
    let neu = 0;
    for (const faktor of faktoren) {
      const klartext = await entschluesseln(quelle, faktor).catch(async () => {
        await entschluesseln(ziel, faktor).catch(() => {
          throw new Error("A second factor could not be decrypted with either key. No changes were saved.");
        });
        return null;
      });
      if (!klartext) continue;
      const [secret, backupCodes] = await Promise.all(klartext.map((data) => symmetricEncrypt({ key: ziel, data })));
      await tx.update(zweiFaktor).set({ secret, backupCodes }).where(eq(zweiFaktor.id, faktor.id));
      neu++;
    }
    return { neu, aktuell: faktoren.length - neu };
  });
  console.log(`Second factors re-encrypted: ${ergebnis.neu}. Already on the destination key: ${ergebnis.aktuell}.`);
} finally {
  await pool.end();
}
