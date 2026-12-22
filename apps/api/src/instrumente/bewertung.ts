import { pruefeRundeFuerEntwurf, schliesseRundeOhneEntwuerfe, stelleRundeSicher } from "./bewertungsstichtag";
import { and, desc, eq, lte, or, sql } from "drizzle-orm";
import { aenderung, bewertung, fonds, snapshotAuftrag, type Bewertungsbogen } from "@carraway/db";
import { Fachfehler } from "../fehler";
import type { Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { ermittleBeteiligungsstatus } from "../kennzahlen/beteiligungsstatus";
import { pruefeRundenbegruendung } from "./bewertungspruefung";
import { pruefePeriodensperre, sperreBeteiligung } from "./zustand";

/**
 * Bewertungen je Stichtag mit Freigabe (Etappe 5). Nur `freigegeben` zählt für NAV, Snapshots und Berichte. Eine freigegebene
 * Bewertung wird nie geändert (Trigger); eine Korrektur ist eine neue Bewertung zum selben Stichtag, die die alte ersetzt
 * (Status `ersetzt`, `ersetzt_am`), die Historie bleibt über `ersetzt_bewertung_id` erhalten.
 */

export type BewertungZeile = typeof bewertung.$inferSelect;
/** Kennzahlenwerte unterliegen auch im Bewertungsbogen ihren eigenen Leserechten. */
export function ohneBogenKennzahlen<T extends BewertungZeile>(z: T): T {
  return z.bogen ? { ...z, bogen: { ...z.bogen, metrics: [], missing: z.bogen.missing.filter((m) => m.startsWith("criterion:")) } } : z;
}

export type Methode = BewertungZeile["methode"];

/** Methoden, für die keine Begründung nötig ist (Ansatz zu Anschaffungskosten). */
export const METHODEN_OHNE_BEGRUENDUNG: readonly Methode[] = ["anschaffungskosten"];

/** Letzte freigegebene Bewertung am oder vor dem Stichtag, `null` ohne Bewertung. */
export async function letzteBewertung(tx: Tx, beteiligungId: string, stichtag: string) {
  const [zeile] = await tx
    .select()
    .from(bewertung)
    .where(and(eq(bewertung.beteiligungId, beteiligungId), eq(bewertung.status, "freigegeben"), lte(bewertung.stichtag, stichtag)))
    .orderBy(desc(bewertung.stichtag))
    .limit(1);
  return zeile ?? null;
}

/** Grundlage für Folgeereignisse. Ein offener manueller Entwurf verändert den Buchungsstand nicht. */
export async function letzteEreignisgrundlage(tx: Tx, beteiligungId: string, stichtag: string) {
  const [zeile] = await tx.select().from(bewertung)
    .where(and(eq(bewertung.beteiligungId, beteiligungId), lte(bewertung.stichtag, stichtag),
      or(eq(bewertung.status, "freigegeben"), and(eq(bewertung.status, "entwurf"), eq(bewertung.ereignisbewertung, true)))))
    .orderBy(desc(bewertung.stichtag), desc(bewertung.erfasstAm), desc(bewertung.id)).limit(1);
  return zeile ?? null;
}

/** Vier-Augen-Prinzip auf angemeldeten Personen: Die Freigabe verlangt eine andere Benutzer-ID als die Erstellung. */
export function verlangeAnderenAkteur(erstelltVon: string, akteur: string) {
  if (erstelltVon === akteur) {
    throw new Fachfehler(409, "four_eyes_violated", "The approval must come from a different actor than the creation.");
  }
}

export async function benoetigteBewertungsfreigaben(tx: Tx, fondsId: string, schreiben = false) {
  const abfrage = tx.select({ anzahl: fonds.bewertungsfreigaben }).from(fonds).where(eq(fonds.id, fondsId));
  const [regel] = await (schreiben ? abfrage.for("share") : abfrage);
  return regel?.anzahl ?? 1;
}

async function fruehereUrheber(tx: Tx, entwurf: BewertungZeile): Promise<string[]> {
  const bearbeitungen = await tx.select({ vorher: aenderung.vorher }).from(aenderung)
    .where(and(eq(aenderung.tabelle, "bewertung"), eq(aenderung.datensatzId, entwurf.id), eq(aenderung.aktion, "aendern")));
  return bearbeitungen.flatMap(({ vorher }) => {
    const urheber = (vorher as { erstelltVon?: unknown } | null)?.erstelltVon;
    return typeof urheber === "string" ? [urheber] : [];
  });
}

/** Fordert die Neuberechnung der Snapshots an (Änderungen per UPDATE löst der Trigger auch aus; dies ist die Absicherung im selben Korb). */
async function fordereNeuberechnungAn(tx: Tx, fondsId: string) {
  await tx.insert(snapshotAuftrag).values({ fondsId, stichtag: null }).onConflictDoNothing();
}

async function aktuelleFreigegeben(tx: Tx, beteiligungId: string, stichtag: string) {
  const [zeile] = await tx
    .select()
    .from(bewertung)
    .where(and(eq(bewertung.beteiligungId, beteiligungId), eq(bewertung.stichtag, stichtag), eq(bewertung.status, "freigegeben")))
    .for("update");
  return zeile ?? null;
}

/** Markiert die geltende Bewertung als ersetzt (gilt ab jetzt nicht mehr). */
async function ersetzeAlte(tx: Tx, protokoll: Protokollant, alt: BewertungZeile) {
  const [nachher] = await tx.update(bewertung).set({ status: "ersetzt", ersetztAm: new Date() }).where(eq(bewertung.id, alt.id)).returning();
  await protokoll("ersetzen", "bewertung", alt.id, ohneBogenKennzahlen(alt), nachher ? ohneBogenKennzahlen(nachher) : nachher);
}

/**
 * Systembuchung: Eine Bewertung, die aus einem gebuchten Ereignis folgt (Verkauf, Wandlung, Insolvenz, Verkäuferdarlehen),
 * wird bei der Standardeinstellung sofort freigegeben. Sind zwei Freigaben nötig, entsteht ein Entwurf.
 * Eine geltende Bewertung desselben Stichtags wird bei der endgültigen Freigabe ersetzt.
 */
export async function setzeBewertung(
  tx: Tx,
  protokoll: Protokollant,
  b: { id: string; fondsId: string },
  stichtag: string,
  wert: string,
  methode: Methode,
  begruendung: string,
) {
  if (await benoetigteBewertungsfreigaben(tx, b.fondsId, true) === 2) {
    await sperreBeteiligung(tx, b.id);
    await pruefePeriodensperre(tx, b.fondsId, stichtag);
    const vorher = await letzteEreignisgrundlage(tx, b.id, stichtag);
    if (vorher?.status === "entwurf" && vorher.stichtag === stichtag && vorher.freigaben.length) {
      const [nachher] = await tx.update(bewertung).set({ freigaben: [] }).where(eq(bewertung.id, vorher.id)).returning();
      await protokoll("aendern", "bewertung", vorher.id, vorher, nachher);
    }
    const runde = await stelleRundeSicher(tx, protokoll, b.fondsId, stichtag);
    const [entwurf] = await tx.insert(bewertung).values({
      beteiligungId: b.id, stichtag, wert, methode, begruendung, ereignisbewertung: true, bewertungsrundeId: runde.id,
      erstelltVon: protokoll.akteur, erfasstAm: sql`clock_timestamp()`,
    }).returning();
    await protokoll("anlegen", "bewertung", entwurf!.id, null, entwurf);
    return entwurf!;
  }
  await pruefePeriodensperre(tx, b.fondsId, stichtag);
  const alt = await aktuelleFreigegeben(tx, b.id, stichtag);
  if (alt) await ersetzeAlte(tx, protokoll, alt);
  const jetzt = new Date();
  const [neu] = await tx
    .insert(bewertung)
    .values({
      beteiligungId: b.id,
      stichtag,
      wert,
      methode,
      begruendung,
      status: "freigegeben",
      ereignisbewertung: true,
      erstelltVon: protokoll.akteur,
      freigegebenVon: "system:ereignis",
      freigegebenAm: jetzt,
      erfasstAm: jetzt,
      ersetztBewertungId: alt?.id ?? null,
    })
    .returning();
  if (!neu) throw new Error("Bewertung nicht angelegt");
  await protokoll("anlegen", "bewertung", neu.id, null, ohneBogenKennzahlen(neu));
  await fordereNeuberechnungAn(tx, b.fondsId);
  return neu;
}

/** Nimmt eine Systembewertung zurück (Status `ersetzt`), z. B. beim Storno eines Verkaufs; ohne Nachfolger. */
export async function nimmBewertungZurueck(tx: Tx, protokoll: Protokollant, bewertungId: string, fondsId: string) {
  const [zeile] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId)).for("update");
  if (zeile?.status === "entwurf") {
    await verwirfEntwurf(tx, protokoll, zeile.id, true);
    return;
  }
  if (!zeile || zeile.status !== "freigegeben") return;
  await pruefePeriodensperre(tx, fondsId, zeile.stichtag);
  await ersetzeAlte(tx, protokoll, zeile);
  await fordereNeuberechnungAn(tx, fondsId);
}

export interface NeueBewertungEingabe {
  id?: string;
  stichtag: string;
  wert: string;
  /** Lokaler Wert mit festgehaltenem Kurs (Etappe 21), bereits aufgelöst (`waehrung/betrag.ts`). */
  lokal?: { wertLokal: string; kurs: string; kursId: string | null } | null | undefined;
  methode: Methode;
  begruendung?: string | null;
  grundlage?: string | null;
  bewertungsrundeId?: string | null;
  bogen?: Bewertungsbogen;
}

/** Prüft die Regel „Begründung bei allen Methoden außer Anschaffungskosten“. */
export function pruefeBegruendung(methode: Methode, begruendung: string | null | undefined) {
  if (!METHODEN_OHNE_BEGRUENDUNG.includes(methode) && !begruendung?.trim()) {
    throw new Fachfehler(400, "invalid_input", "The input is invalid.", {
      felder: [{ feld: "begruendung", code: "justification_required", meldung: "A justification is required for this method" }],
    });
  }
}

/** Nach dem Datum des Exits gibt es nichts mehr zu bewerten; bis zu diesem Datum bleiben Bewertungen erlaubt. */
async function pruefeVorExit(tx: Tx, beteiligungId: string, stichtag: string) {
  const stand = (await ermittleBeteiligungsstatus(tx, { beteiligungId }, stichtag)).get(beteiligungId);
  const exit = stand?.status === "exit" ? stand.austritt?.datum : null;
  if (exit && stichtag > exit) {
    throw new Fachfehler(409, "valuation_after_exit", "The as-of date is after the exit of this investment.", { exitDate: exit });
  }
}

/** Legt einen Entwurf an. Die Beteiligung ist gesperrt; je Beteiligung und Stichtag gibt es höchstens einen offenen Entwurf. */
export async function legeEntwurfAn(tx: Tx, protokoll: Protokollant, beteiligungId: string, e: NeueBewertungEingabe, optionen: { bestandsdaten?: boolean } = {}) {
  const b = await sperreBeteiligung(tx, beteiligungId);
  // Der Import übernimmt vorhandene Bestände, auch Bewertungen nach einem Exit.
  if (!optionen.bestandsdaten) await pruefeVorExit(tx, beteiligungId, e.stichtag);
  await pruefePeriodensperre(tx, b.fondsId, e.stichtag);
  if (e.bewertungsrundeId) await pruefeRundeFuerEntwurf(tx, e.bewertungsrundeId, b.fondsId, e.stichtag);
  pruefeBegruendung(e.methode, e.begruendung);
  const [offen] = await tx
    .select({ id: bewertung.id })
    .from(bewertung)
    .where(and(eq(bewertung.beteiligungId, beteiligungId), eq(bewertung.stichtag, e.stichtag), eq(bewertung.status, "entwurf"), eq(bewertung.ereignisbewertung, false)));
  if (offen) throw new Fachfehler(409, "valuation_draft_exists", "A draft already exists for this as-of date.", { bewertungId: offen.id });
  const geltend = await aktuelleFreigegeben(tx, beteiligungId, e.stichtag);
  const rundeId = e.bewertungsrundeId ?? (await stelleRundeSicher(tx, protokoll, b.fondsId, e.stichtag)).id;
  const [neu] = await tx
    .insert(bewertung)
    .values({
      ...(e.id ? { id: e.id } : {}),
      beteiligungId,
      stichtag: e.stichtag,
      wert: e.wert,
      wertLokal: e.lokal?.wertLokal ?? null,
      kurs: e.lokal?.kurs ?? null,
      kursId: e.lokal?.kursId ?? null,
      methode: e.methode,
      begruendung: e.begruendung?.trim() || null,
      grundlage: e.grundlage?.trim() || null,
      bogen: e.bogen ?? null,
      status: "entwurf",
      erstelltVon: protokoll.akteur,
      ersetztBewertungId: geltend?.id ?? null,
      bewertungsrundeId: rundeId,
    })
    .returning();
  if (!neu) throw new Error("Bewertung nicht angelegt");
  await protokoll("anlegen", "bewertung", neu.id, null, ohneBogenKennzahlen(neu));
  return { bewertung: neu, ersetzt: geltend, fondsId: b.fondsId };
}

/**
 * Gibt einen Entwurf frei (Vier-Augen: andere Person als der Ersteller). Eine geltende Bewertung desselben
 * Stichtags wird dabei ersetzt. Die Beteiligung ist gesperrt, das schließt Gleichzeitigkeit mit Verkäufen und anderen Freigaben aus.
 */
export async function gibBewertungFrei(tx: Tx, protokoll: Protokollant, bewertungId: string, wiederholungErlaubt = false) {
  const [vorab] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId));
  if (!vorab) throw new Fachfehler(404, "valuation_not_found", "Valuation not found.");
  const b = await sperreBeteiligung(tx, vorab.beteiligungId);
  const [vorher] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId)).for("update");
  if (!vorher) throw new Fachfehler(404, "valuation_not_found", "Valuation not found.");
  if (vorher.status !== "entwurf") {
    throw new Fachfehler(409, "valuation_status_invalid", `The valuation has the status "${vorher.status}".`, { status: vorher.status });
  }
  if (vorher.ereignisbewertung) {
    const [aktuell] = await tx.select({ id: bewertung.id }).from(bewertung)
      .where(and(eq(bewertung.beteiligungId, b.id), eq(bewertung.stichtag, vorher.stichtag), eq(bewertung.ereignisbewertung, true),
        or(eq(bewertung.status, "entwurf"), eq(bewertung.status, "freigegeben"))))
      .orderBy(desc(bewertung.erfasstAm), desc(bewertung.id)).limit(1);
    if (aktuell?.id !== vorher.id) throw new Fachfehler(409, "valuation_event_superseded", "A later event valuation exists for this date.");
  }
  verlangeAnderenAkteur(vorher.erstelltVon, protokoll.akteur);
  // Auch ältere Entwürfe können Urheber haben, die nur im Protokoll stehen.
  const urheber = new Set([...vorher.entwurfUrheber, ...await fruehereUrheber(tx, vorher)]);
  // Wer den Ausgangswert als Ausnahme übernommen hat, gibt die Bewertung darauf nicht frei (Vier-Augen, Issue #686).
  if (vorher.bogen?.referenceExceptionBy) urheber.add(vorher.bogen.referenceExceptionBy);
  for (const person of urheber) verlangeAnderenAkteur(person, protokoll.akteur);
  // Freigabe und Ersetzung buchen einen Wert zum Stichtag: in gesperrter Periode nicht erlaubt (zusätzlich der Trigger).
  await pruefePeriodensperre(tx, b.fondsId, vorher.stichtag);
  await pruefeRundenbegruendung(tx, b, vorher);
  const anzahl = await benoetigteBewertungsfreigaben(tx, b.fondsId, true);
  const freigabe = { von: protokoll.akteur, am: new Date().toISOString() };
  const protokollierte = anzahl === 2 ? [...vorher.freigaben, freigabe] : [];
  if (anzahl === 2) {
    if (vorher.freigaben.some(({ von }) => von === protokoll.akteur)) {
      if (wiederholungErlaubt) return vorher;
      throw new Fachfehler(409, "four_eyes_violated", "The second approval must come from a different approver.");
    }
    if (protokollierte.length < anzahl) {
      const [teilfreigabe] = await tx.update(bewertung).set({ freigaben: protokollierte })
        .where(eq(bewertung.id, bewertungId)).returning();
      await protokoll("teilfreigeben", "bewertung", bewertungId, ohneBogenKennzahlen(vorher), ohneBogenKennzahlen(teilfreigabe!));
      return teilfreigabe!;
    }
  }
  const alt = await aktuelleFreigegeben(tx, vorher.beteiligungId, vorher.stichtag);
  if (alt) await ersetzeAlte(tx, protokoll, alt);
  const [nachher] = await tx
    .update(bewertung)
    .set({ status: "freigegeben", freigegebenVon: protokoll.akteur, freigegebenAm: new Date(freigabe.am), freigaben: protokollierte, ersetztBewertungId: alt?.id ?? null })
    .where(eq(bewertung.id, bewertungId))
    .returning();
  if (!nachher) throw new Error("Bewertung nicht freigegeben");
  await protokoll("freigeben", "bewertung", bewertungId, ohneBogenKennzahlen(vorher), ohneBogenKennzahlen(nachher));
  await fordereNeuberechnungAn(tx, b.fondsId);
  if (!wiederholungErlaubt) await schliesseRundeOhneEntwuerfe(tx, protokoll, vorher.bewertungsrundeId);
  return nachher;
}

export interface EntwurfAenderung {
  wert?: string | undefined;
  /** Neuer lokaler Wert (aufgelöst); bei einer Änderung nur des Fondswerts entfällt der lokale Wert, damit nichts Veraltetes stehen bleibt. */
  lokal?: { wertLokal: string; kurs: string; kursId: string | null } | null | undefined;
  methode?: Methode | undefined;
  begruendung?: string | null | undefined;
  /** Die Begründung stammt aus Dokumenten (KI-Entwurf): Das Änderungsprotokoll hält dann nur ihre Länge fest, nie den Text. */
  begruendungNurMetadaten?: boolean | undefined;
  bogen?: { beteiligungId: string; stichtag: string; inhalt: Bewertungsbogen };
}

/**
 * Ändert einen offenen Entwurf (Wert, Methode, Begründung). Die Beteiligung ist gesperrt, die Periodensperre gilt wie beim Anlegen,
 * die Begründungsregel wird auf dem Stand nach der Änderung geprüft. Wer ändert, ist danach der Urheber des Entwurfs
 * (`erstellt_von`). Frühere Urheber bleiben in der Urheberliste und im Änderungsprotokoll.
 * Die Freigabe verlangt eine von allen Urhebern unabhängige Person.
 */
export async function aendereEntwurf(tx: Tx, protokoll: Protokollant, bewertungId: string, e: EntwurfAenderung) {
  const [vorab] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId));
  if (!vorab) throw new Fachfehler(404, "valuation_not_found", "Valuation not found.");
  if (e.bogen && (!vorab.bogen || vorab.beteiligungId !== e.bogen.beteiligungId || vorab.stichtag !== e.bogen.stichtag)) {
    throw new Fachfehler(409, "valuation_sheet_mismatch", "The draft must be a valuation sheet for this investment and date.");
  }
  const b = await sperreBeteiligung(tx, vorab.beteiligungId);
  const [vorher] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId)).for("update");
  if (!vorher || vorher.status !== "entwurf") {
    throw new Fachfehler(409, "valuation_status_invalid", `The valuation has the status "${vorher?.status ?? "?"}".`, { status: vorher?.status ?? null });
  }
  await pruefePeriodensperre(tx, b.fondsId, vorher.stichtag);
  if (!e.bogen && vorher.bogen) throw new Fachfehler(409, "valuation_sheet_immutable", "Edit this draft using the valuation sheet.");
  if (e.bogen && vorher.erstelltVon !== protokoll.akteur) {
    throw new Fachfehler(403, "forbidden", "Only the author may edit this valuation sheet.");
  }
  const methode = e.methode ?? vorher.methode;
  const begruendung = e.begruendung === undefined ? vorher.begruendung : (e.begruendung?.trim() || null);
  pruefeBegruendung(methode, begruendung);
  const [nachher] = await tx
    .update(bewertung)
    .set({
      wert: e.wert ?? vorher.wert,
      ...(e.bogen ? { bogen: e.bogen.inhalt } : {}),
      ...(e.lokal ? { wertLokal: e.lokal.wertLokal, kurs: e.lokal.kurs, kursId: e.lokal.kursId } : e.wert !== undefined ? { wertLokal: null, kurs: null, kursId: null } : {}),
      methode,
      begruendung,
      erstelltVon: protokoll.akteur,
      entwurfUrheber: [...new Set([...vorher.entwurfUrheber, vorher.erstelltVon])],
      freigaben: [],
    })
    .where(eq(bewertung.id, bewertungId))
    .returning();
  if (!nachher) throw new Error("Bewertung nicht geändert");
  const ohneText = <T extends { begruendung: string | null }>(z: T) => (e.begruendungNurMetadaten ? { ...z, begruendung: z.begruendung ? { zeichen: z.begruendung.length } : null } : z);
  await protokoll("aendern", "bewertung", bewertungId, ohneText(ohneBogenKennzahlen(vorher)), ohneText(ohneBogenKennzahlen(nachher)));
  return nachher;
}

export async function verwirfEntwurf(tx: Tx, protokoll: Protokollant, bewertungId: string, ereignisStorno = false, nurEigenerBogen = false) {
  const [vorab] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId));
  if (!vorab) throw new Fachfehler(404, "valuation_not_found", "Valuation not found.");
  await sperreBeteiligung(tx, vorab.beteiligungId);
  const [vorher] = await tx.select().from(bewertung).where(eq(bewertung.id, bewertungId)).for("update");
  if (!vorher || vorher.status !== "entwurf") {
    throw new Fachfehler(409, "valuation_status_invalid", `The valuation has the status "${vorher?.status ?? "?"}".`, { status: vorher?.status ?? null });
  }
  if (nurEigenerBogen && (!vorher.bogen || vorher.erstelltVon !== protokoll.akteur)) {
    throw new Fachfehler(403, "forbidden", "Only the author or an approver may discard this valuation sheet.");
  }
  if (vorher.ereignisbewertung && !ereignisStorno) {
    throw new Fachfehler(409, "valuation_event_reversal_required", "Reverse the underlying event to remove its valuation.");
  }
  const [nachher] = await tx.update(bewertung).set({ status: "verworfen" }).where(eq(bewertung.id, bewertungId)).returning();
  await protokoll("verwerfen", "bewertung", bewertungId, ohneBogenKennzahlen(vorher), nachher ? ohneBogenKennzahlen(nachher) : nachher);
  return nachher!;
}
