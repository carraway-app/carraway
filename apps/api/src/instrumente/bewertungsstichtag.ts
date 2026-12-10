import { and, desc, eq, sql } from "drizzle-orm";
import { bewertung, bewertungsrunde, fonds } from "@carraway/db";
import { Fachfehler } from "../fehler";
import type { Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";

export async function findeOffeneRunde(tx: Tx, fondsId: string, stichtag: string, sperren = false) {
  const abfrage = tx.select().from(bewertungsrunde)
    .where(and(eq(bewertungsrunde.fondsId, fondsId), eq(bewertungsrunde.stichtag, stichtag), eq(bewertungsrunde.status, "entwurf")))
    .orderBy(desc(bewertungsrunde.erstelltAm), desc(bewertungsrunde.id)).limit(1);
  const [runde] = await (sperren ? abfrage.for("no key update") : abfrage);
  return runde;
}

/** Serialisiert nur die erstmalige Anlage für einen Stichtag, auch bei parallelen Entwürfen anderer Beteiligungen. */
export async function stelleRundeSicher(
  tx: Tx, protokoll: Protokollant, fondsId: string, stichtag: string, vorschlag: "fortschreiben" | "letzte_runde" = "fortschreiben",
) {
  const offen = await findeOffeneRunde(tx, fondsId, stichtag, true);
  if (offen) return offen;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`valuation:${fondsId}:${stichtag}`}, 0))`);
  const parallel = await findeOffeneRunde(tx, fondsId, stichtag, true);
  if (parallel) return parallel;
  const [f] = await tx.select({ pruefung: fonds.bewertungspruefung }).from(fonds).where(eq(fonds.id, fondsId));
  const [runde] = await tx.insert(bewertungsrunde)
    .values({ fondsId, stichtag, vorschlag, pruefpflicht: f?.pruefung?.aktiv === true, erstelltVon: protokoll.akteur }).returning();
  await protokoll("anlegen", "bewertungsrunde", runde!.id, null, runde);
  return runde!;
}

/** Prüft, dass eine Runde für Entwürfe angegeben werden darf: offen, gleicher Fonds, gleicher Stichtag. */
export async function pruefeRundeFuerEntwurf(tx: Tx, rundeId: string, fondsId: string, stichtag: string) {
  const runde = await sperreRunde(tx, rundeId);
  if (runde.status !== "entwurf") {
    throw new Fachfehler(409, "valuation_status_invalid", `The valuation round has the status "${runde.status}".`, { status: runde.status });
  }
  if (runde.fondsId !== fondsId || runde.stichtag !== stichtag) {
    throw new Fachfehler(409, "valuation_round_mismatch", "The round belongs to a different fund or as-of date.");
  }
}

export async function sperreRunde(tx: Tx, id: string) {
  const [runde] = await tx.select().from(bewertungsrunde).where(eq(bewertungsrunde.id, id)).for("no key update");
  if (!runde) throw new Fachfehler(404, "valuation_round_not_found", "Valuation round not found.");
  return runde;
}

/** Schließt nach einer Einzelfreigabe die Runde ab, sobald kein Entwurf mehr offen ist. */
export async function schliesseRundeOhneEntwuerfe(tx: Tx, protokoll: Protokollant, id: string | null, nachVerwerfen = false) {
  if (!id) return;
  const runde = await sperreRunde(tx, id);
  if (runde.status !== "entwurf") return;
  const [offen] = await tx.select({ id: bewertung.id }).from(bewertung)
    .where(and(eq(bewertung.bewertungsrundeId, id), eq(bewertung.status, "entwurf"))).limit(1);
  if (offen) return;
  const [freigabe] = nachVerwerfen ? await tx.select({ id: bewertung.id, von: bewertung.freigegebenVon, am: bewertung.freigegebenAm })
    .from(bewertung).where(and(eq(bewertung.bewertungsrundeId, id), eq(bewertung.status, "freigegeben")))
    .orderBy(desc(bewertung.freigegebenAm)).limit(1) : [];
  const verwerfen = nachVerwerfen && !freigabe;
  const [nachher] = await tx.update(bewertungsrunde)
    .set(verwerfen ? { status: "verworfen" } : { status: "freigegeben", freigegebenVon: freigabe?.von ?? protokoll.akteur, freigegebenAm: freigabe?.am ?? new Date() })
    .where(eq(bewertungsrunde.id, id)).returning();
  await protokoll(verwerfen ? "verwerfen" : "freigeben", "bewertungsrunde", id, runde, nachher);
}
