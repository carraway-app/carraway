import { AsyncLocalStorage } from "node:async_hooks";
import type { Db } from "@carraway/db";
import { sql } from "drizzle-orm";
import { Fachfehler } from "./fehler";

const SPERRE = 80533;
const laufend = new AsyncLocalStorage<boolean>();

export const betriebBelegt = () => new Fachfehler(409, "maintenance_busy", "Another request or background job is running. Please try again.");

/** Gemeinsame Sperre über Prozesse hinweg. Unteraufrufe der HTTP-App behalten die Sperre des äußeren Aufrufs. */
export async function imLaufendenBetrieb<T>(db: Db, arbeit: () => Promise<T>, warten = false): Promise<T | undefined> {
  if (laufend.getStore()) return arbeit();
  return db.transaction(async tx => {
    if (warten) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(${SPERRE})`);
    } else {
      const { rows } = await tx.execute<{ frei: boolean }>(sql`SELECT pg_try_advisory_xact_lock_shared(${SPERRE}) AS frei`);
      if (!rows[0]!.frei) return undefined;
    }
    return laufend.run(true, arbeit);
  });
}

export function beiRuhendemBetrieb<T>(db: Db, arbeit: () => Promise<T>): Promise<T> {
  if (laufend.getStore()) throw betriebBelegt();
  return db.transaction(async tx => {
    const { rows } = await tx.execute<{ frei: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${SPERRE}) AS frei`);
    if (!rows[0]!.frei) throw betriebBelegt();
    return arbeit();
  });
}
