import { sql } from "drizzle-orm";
import type { Db } from "@carraway/db";
import type { Job, PgBoss } from "pg-boss";
import { imLaufendenBetrieb } from "./betriebssperre";

/** Kapselt alle registrierten Fach-Worker, einschließlich der Erweiterungen. */
export function sichereJobverarbeitung(boss: PgBoss, db: Db, sperrDb: Db) {
  boss.work = new Proxy(boss.work.bind(boss), {
    apply(work, _thisArg, args: unknown[]) {
      const name = args[0] as string;
      const index = args.length - 1;
      const handler = args[index] as (jobs: Job[], ...optionen: unknown[]) => Promise<unknown>;
      args[index] = (jobs: Job[], ...optionen: unknown[]) => imLaufendenBetrieb(sperrDb, async () => {
        // Ein Poller kann Jobs vor der Sperre abgeholt haben und erst danach in den Handler gelangen.
        const { rows } = await db.execute<{ id: string }>(sql`SELECT id FROM pgboss.job
          WHERE name = ${name} AND id = ANY(${sql.param(jobs.map(j => j.id))}::uuid[]) AND state = 'active'`);
        const vorhanden = new Set(rows.map(r => r.id));
        const aktuell = jobs.filter(j => vorhanden.has(j.id));
        return aktuell.length ? handler(aktuell, ...optionen) : undefined;
      }, true);
      return Reflect.apply(work, boss, args);
    },
  });
}
