import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { beteiligung, bewertung, bewertungsrunde, finanzierungsrunde, organisation, rundenposition } from "@carraway/db";
import { Decimal } from "@carraway/rechenkern";
import { Fachfehler } from "../fehler";
import type { Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { findeOffeneRunde, sperreRunde, stelleRundeSicher } from "./bewertungsstichtag";
import { pruefePeriodensperre } from "./zustand";
import { gibBewertungFrei, legeEntwurfAn, verlangeAnderenAkteur, verwirfEntwurf, type Methode } from "./bewertung";

/**
 * Massen-Neubewertung: Entwürfe für alle aktiven Beteiligungen eines Fonds, die zum Stichtag noch keine Bewertung
 * (weder freigegeben noch Entwurf) haben, in einer Runde gebündelt; die Runde wird mit einer Freigabe freigegeben.
 *
 * - `fortschreiben`: der zuletzt freigegebene Wert vor dem Stichtag, mit seiner Methode.
 * - `letzte_runde`: Preis je Anteil der letzten Finanzierungsrunde des Unternehmens bis zum Stichtag × Anteile, die der Fonds
 *   in Runden bis zum Stichtag hält. Fehlen Runde oder Anteile (z. B. bei Darlehen), wird fortgeschrieben.
 */

export type Vorschlag = "fortschreiben" | "letzte_runde";

export interface Uebersprungen {
  beteiligungId: string;
  /** Fehlt in Listen, die vor dieser Angabe gespeichert wurden. */
  organisationId?: string;
  organisation: string;
  grund: "bewertung_vorhanden" | "entwurf_vorhanden" | "keine_vorherige_bewertung";
}

export async function legeRundeAn(tx: Tx, protokoll: Protokollant, fondsId: string, stichtag: string, vorschlag: Vorschlag, auswahl?: string[]) {
  await pruefePeriodensperre(tx, fondsId, stichtag);
  let runde = await findeOffeneRunde(tx, fondsId, stichtag);
  // Die ältere Sammelaktion behält ihre Bedeutung. Der Arbeitsraum übergibt immer eine explizite Auswahl.
  if (!auswahl && runde) throw new Fachfehler(409, "valuation_round_open", "There is already an open valuation round for this as-of date.", { bewertungsrundeId: runde.id });

  const aktive = await tx
    .select({ b: beteiligung, organisation: organisation.name })
    .from(beteiligung)
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .where(and(eq(beteiligung.fondsId, fondsId), eq(beteiligung.status, "aktiv"), lte(beteiligung.erstinvestment, stichtag),
      auswahl ? inArray(beteiligung.id, auswahl) : undefined))
    .orderBy(asc(beteiligung.id)).for("update", { of: beteiligung });

  const ids = aktive.map((a) => a.b.id);
  const vorhandene = ids.length
    ? await tx
        .select({ beteiligungId: bewertung.beteiligungId, status: bewertung.status })
        .from(bewertung)
        .where(and(inArray(bewertung.beteiligungId, ids), eq(bewertung.stichtag, stichtag), inArray(bewertung.status, ["freigegeben", "entwurf"])))
    : [];
  const hat = (id: string, status: string) => vorhandene.some((v) => v.beteiligungId === id && v.status === status);

  // Letzte freigegebene Bewertung vor dem Stichtag je Beteiligung
  const letzte = ids.length
    ? (
        await tx.execute<{ beteiligung_id: string; stichtag: string; wert: string; methode: Methode }>(sql`
          SELECT DISTINCT ON (beteiligung_id) beteiligung_id, stichtag::text AS stichtag, wert::text AS wert, methode::text AS methode
          FROM bewertung
          WHERE status = 'freigegeben' AND stichtag < ${stichtag}::date AND beteiligung_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
          ORDER BY beteiligung_id, stichtag DESC`)
      ).rows
    : [];

  // Letzte Runde und Anteile des Fonds je Unternehmen
  const organisationen = [...new Set(aktive.map((a) => a.b.organisationId))];
  const runden = organisationen.length
    ? await tx
        .select()
        .from(finanzierungsrunde)
        .where(and(inArray(finanzierungsrunde.organisationId, organisationen), lte(finanzierungsrunde.datum, stichtag), eq(finanzierungsrunde.status, "abgeschlossen"), eq(finanzierungsrunde.art, "eigenkapital")))
        .orderBy(desc(finanzierungsrunde.datum), desc(finanzierungsrunde.erstelltAm))
    : [];
  const positionen = runden.length
    ? await tx
        .select()
        .from(rundenposition)
        .where(and(inArray(rundenposition.rundeId, runden.map((r) => r.id)), eq(rundenposition.fondsId, fondsId)))
    : [];

  let rundeFuerEntwurf: typeof runde;
  const entwuerfe: (typeof bewertung.$inferSelect)[] = [];
  const uebersprungen: Uebersprungen[] = [];
  for (const { b, organisation: name } of aktive) {
    if (hat(b.id, "freigegeben")) {
      uebersprungen.push({ beteiligungId: b.id, organisationId: b.organisationId, organisation: name, grund: "bewertung_vorhanden" });
      continue;
    }
    if (hat(b.id, "entwurf")) {
      uebersprungen.push({ beteiligungId: b.id, organisationId: b.organisationId, organisation: name, grund: "entwurf_vorhanden" });
      continue;
    }
    let wert: string | null = null;
    let methode: Methode = "sonstige";
    let begruendung = "";
    if (vorschlag === "letzte_runde") {
      const eigene = runden.filter((r) => r.organisationId === b.organisationId);
      const juengste = eigene[0];
      const anteile = positionen.filter((p) => eigene.some((r) => r.id === p.rundeId)).reduce((s, p) => s.plus(p.anteile), new Decimal(0));
      if (juengste && anteile.greaterThan(0)) {
        wert = anteile.times(juengste.preisJeAnteil!).toDecimalPlaces(2).toFixed(2);
        methode = "letzte_runde";
        begruendung = `Preis je Anteil der Runde „${juengste.bezeichnung}“ vom ${juengste.datum} (${juengste.preisJeAnteil}) × ${anteile.toFixed(0)} Anteile des Fonds`;
      }
    }
    if (wert === null) {
      const vorherige = letzte.find((l) => l.beteiligung_id === b.id);
      if (!vorherige) {
        uebersprungen.push({ beteiligungId: b.id, organisationId: b.organisationId, organisation: name, grund: "keine_vorherige_bewertung" });
        continue;
      }
      wert = vorherige.wert;
      methode = vorherige.methode;
      begruendung =
        vorschlag === "letzte_runde"
          ? `Fortgeschrieben vom ${vorherige.stichtag} (keine Runde mit Anteilen des Fonds)`
          : `Fortgeschrieben vom ${vorherige.stichtag}`;
    }
    rundeFuerEntwurf ??= await stelleRundeSicher(tx, protokoll, fondsId, stichtag, vorschlag);
    const { bewertung: neu } = await legeEntwurfAn(tx, protokoll, b.id, { stichtag, wert, methode, begruendung, bewertungsrundeId: rundeFuerEntwurf.id });
    entwuerfe.push(neu);
  }
  runde = rundeFuerEntwurf ?? runde;
  if (!auswahl) runde ??= await stelleRundeSicher(tx, protokoll, fondsId, stichtag, vorschlag);
  if (runde && uebersprungen.length) {
    const [mitListe] = await tx.update(bewertungsrunde).set({ uebersprungen: sql`${bewertungsrunde.uebersprungen} || ${JSON.stringify(uebersprungen)}::jsonb` })
      .where(eq(bewertungsrunde.id, runde.id)).returning();
    runde = mitListe ?? runde;
  }
  return { runde: runde ?? null, bewertungen: entwuerfe, uebersprungen };
}

async function sperreRundeMitBeteiligungen(tx: Tx, id: string) {
  const [runde] = await tx.select({ fondsId: bewertungsrunde.fondsId }).from(bewertungsrunde).where(eq(bewertungsrunde.id, id));
  if (!runde) throw new Fachfehler(404, "valuation_round_not_found", "Valuation round not found.");
  // Dieselbe Sperrreihenfolge wie bei Einzelaktionen: Beteiligung, dann Runde.
  await tx.select({ id: beteiligung.id }).from(beteiligung).where(eq(beteiligung.fondsId, runde.fondsId))
    .orderBy(asc(beteiligung.id)).for("update");
  return sperreRunde(tx, id);
}

function verlangeOffen(runde: typeof bewertungsrunde.$inferSelect) {
  if (runde.status !== "entwurf") {
    throw new Fachfehler(409, "valuation_status_invalid", `The valuation round has the status "${runde.status}".`, { status: runde.status });
  }
}

/** Gibt alle noch offenen Entwürfe der Runde in einer Transaktion frei (Vier-Augen: andere Person als der Ersteller der Runde). */
export async function gibRundeFrei(tx: Tx, protokoll: Protokollant, id: string) {
  const vorher = await sperreRundeMitBeteiligungen(tx, id);
  verlangeOffen(vorher);
  verlangeAnderenAkteur(vorher.erstelltVon, protokoll.akteur);
  await pruefePeriodensperre(tx, vorher.fondsId, vorher.stichtag);
  const offene = await tx
    .select({ id: bewertung.id, beteiligungId: beteiligung.id, organisation: organisation.name })
    .from(bewertung)
    .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .where(and(eq(bewertung.bewertungsrundeId, id), eq(bewertung.status, "entwurf")))
    .orderBy(asc(bewertung.beteiligungId));
  const blockiert: { beteiligungId: string; organisation: string; code: string }[] = [];
  let vierAugenFehler: Fachfehler | undefined;
  let freigegeben = 0;
  let ausstehend = 0;
  for (const { id: bewertungId, ...position } of offene) {
    try {
      const stand = await gibBewertungFrei(tx, protokoll, bewertungId, true);
      if (stand.status === "freigegeben") freigegeben++;
      else ausstehend++;
    } catch (e) {
      // Diese fachlichen Prüfungen in gibBewertungFrei laufen vor jeder Änderung.
      if (!(e instanceof Fachfehler) || !["valuation_round_memo_required", "valuation_round_justification_required",
        "four_eyes_violated", "valuation_event_superseded"].includes(e.code)) throw e;
      if (e.code === "four_eyes_violated") vierAugenFehler ??= e;
      blockiert.push({ ...position, code: e.code });
    }
  }
  if (vierAugenFehler && blockiert.length === offene.length && blockiert.every((p) => p.code === "four_eyes_violated")) {
    throw vierAugenFehler;
  }
  if (ausstehend || blockiert.length) return { runde: vorher, freigegeben, ausstehend, blockiert };
  const [nachher] = await tx
    .update(bewertungsrunde)
    .set({ status: "freigegeben", freigegebenVon: protokoll.akteur, freigegebenAm: new Date() })
    .where(eq(bewertungsrunde.id, id))
    .returning();
  await protokoll("freigeben", "bewertungsrunde", id, vorher, nachher);
  return { runde: nachher!, freigegeben, ausstehend, blockiert };
}

export async function verwirfRunde(tx: Tx, protokoll: Protokollant, id: string) {
  const vorher = await sperreRundeMitBeteiligungen(tx, id);
  verlangeOffen(vorher);
  const offene = await tx
    .select({ id: bewertung.id })
    .from(bewertung)
    .where(and(eq(bewertung.bewertungsrundeId, id), eq(bewertung.status, "entwurf")))
    .orderBy(asc(bewertung.beteiligungId));
  for (const o of offene) await verwirfEntwurf(tx, protokoll, o.id);
  const [nachher] = await tx.update(bewertungsrunde).set({ status: "verworfen" }).where(eq(bewertungsrunde.id, id)).returning();
  await protokoll("verwerfen", "bewertungsrunde", id, vorher, nachher);
  return nachher!;
}
