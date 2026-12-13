import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { fondsAusgleich, fondsAusgleichAnteil, fondsAusgleichMitteilung, fondsClosing, fondsClosingStorno, fondsClosingZusage, kapitalbuchungEntwurf, organisation, type FondsAusgleich } from "@carraway/db";
import { berechneAusgleich, Decimal, type AusgleichsPosten, type Rechenschritt, type Zinsmethode } from "@carraway/rechenkern";
import { Fachfehler } from "../fehler";
import { sperreFonds } from "../instrumente/fondsbewegung";
import { ladeKapitalstand } from "../instrumente/kapitalstand";
import { ladeVerteilungsgrundlagen } from "../instrumente/lp-verteilung";
import { pruefePeriodensperre } from "../instrumente/zustand";
import { heute, type Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { bemerkungenFuer } from "../bemerkungen";

/**
 * Ausgleich bei weiteren Closings (Issue #615, Equalisation). Die Rechnung steht im Rechenkern (`berechneAusgleich`); hier werden die Posten
 * aus den gebuchten Abrufen und Kostenbuchungen vor dem Closing geladen, der Ausgleich gebucht und storniert.
 *
 * - Posten: jeder nicht stornierte Abruf und jede nicht stornierte Kostenbuchung mit Valuta vor dem Wirksamkeitsdatum, mit der bisherigen
 *   Aufteilung je Investor einschließlich früherer Ausgleiche. Ausschüttungen werden nicht ausgeglichen.
 * - Gewichte und Reihenfolge (letzter Cent) sind die der Verteilungsgrundlage am Wirksamkeitsdatum, wie bei jedem späteren Abruf.
 * - Wirkung: Die Kapitaldifferenzen mindern abgerufenes und eingezahltes Kapital der bisherigen Investoren und erhöhen es bei den
 *   nachzahlenden (Zahlung zur Valuta). Kostendifferenzen verteilen frühere Kostenbuchungen ohne Zahlung um. Der Zins geht von den Zahlenden
 *   an die Empfänger und steht neben dem Kapitalkonto.
 * - Nur für das letzte nicht stornierte Closing (Art Closing) und höchstens ein gültiger Ausgleich je Closing. Gebucht wird über die
 *   Vier-Augen-Freigabe (`kapitalentwurf.ts`); vorher zählt nichts.
 */

export type AusgleichsBasis = "abrufe" | "abrufe_und_kosten";
export interface AusgleichsEingabe {
  closingId: string;
  valuta: string;
  zinsvorgabe?: { satz: string; methode: Zinsmethode; ab?: string | null | undefined; bis: string; basis: AusgleichsBasis } | null | undefined;
  bemerkung?: string | null | undefined;
}

/** Der letzte nicht stornierte Vorgang des Fonds (Closing, Verringerung oder Austritt). */
async function letzterVorgang(tx: Pick<Tx, "select">, fondsId: string) {
  const [letzter] = await tx
    .select({ id: fondsClosing.id })
    .from(fondsClosing)
    .leftJoin(fondsClosingStorno, eq(fondsClosingStorno.closingId, fondsClosing.id))
    .where(and(eq(fondsClosing.fondsId, fondsId), isNull(fondsClosingStorno.closingId)))
    .orderBy(desc(fondsClosing.wirksamAm), desc(fondsClosing.erfasstAm), desc(fondsClosing.id))
    .limit(1);
  return letzter?.id ?? null;
}

/** Gültige (nicht stornierte) Ausgleiche, optional nur eines Closings. */
async function gueltigeAusgleiche(tx: Pick<Tx, "execute">, fondsId: string, closingId?: string) {
  const { rows } = await tx.execute<{ id: string; closingId: string; valuta: string }>(sql`
    SELECT g.id, g.closing_id AS "closingId", g.valuta::text FROM fonds_ausgleich g
    WHERE g.fonds_id = ${fondsId}${closingId ? sql` AND g.closing_id = ${closingId}` : sql``}
      AND g.storniert_ausgleich_id IS NULL AND NOT EXISTS (SELECT 1 FROM fonds_ausgleich s WHERE s.storniert_ausgleich_id = g.id)`);
  return rows;
}

/** Ein Closing mit gebuchtem Ausgleich lässt sich nicht stornieren oder korrigieren; ebenso wenig mit offenem Entwurf eines Ausgleichs. */
export async function pruefeClosingOhneAusgleich(tx: Tx, fondsId: string, closingId: string) {
  if ((await gueltigeAusgleiche(tx, fondsId, closingId)).length) {
    throw new Fachfehler(409, "lp_closing_equalization_posted", "An equalization has been posted for this closing. Reverse the equalization first (with its own approval), then the closing.");
  }
  const [entwurf] = await tx.select({ id: kapitalbuchungEntwurf.id }).from(kapitalbuchungEntwurf)
    .where(and(eq(kapitalbuchungEntwurf.art, "fonds_ausgleich"), eq(kapitalbuchungEntwurf.bezugId, closingId), eq(kapitalbuchungEntwurf.status, "entwurf"))).limit(1);
  if (entwurf) throw new Fachfehler(409, "lp_closing_equalization_draft", "An equalization for this closing is waiting for approval. Discard the draft first.");
}

/**
 * Warum ein Closing nicht stornierbar ist (Issue #661), für die Übersicht der Zugänge: Closings mit gültigem Ausgleich (`gebucht`, auch solange
 * dessen Storno auf Freigabe wartet) und Closings mit offenem Ausgleichsentwurf (`entwurf`). Dieselben Regeln wie `pruefeClosingOhneAusgleich`.
 */
export async function ausgleichSperren(tx: Pick<Tx, "execute" | "select">, fondsId: string) {
  const gebucht = new Set((await gueltigeAusgleiche(tx, fondsId)).map((g) => g.closingId));
  const entwuerfe = await tx.select({ bezugId: kapitalbuchungEntwurf.bezugId }).from(kapitalbuchungEntwurf)
    .where(and(eq(kapitalbuchungEntwurf.fondsId, fondsId), eq(kapitalbuchungEntwurf.art, "fonds_ausgleich"), eq(kapitalbuchungEntwurf.status, "entwurf")));
  return { gebucht, entwurf: new Set(entwuerfe.map((e) => e.bezugId)) };
}

/** Ein Abruf oder eine Kostenbuchung, die ein gültiger Ausgleich neu verteilt hat, lässt sich nicht stornieren (die Differenzen blieben stehen). */
export async function pruefePostenOhneAusgleich(tx: Pick<Tx, "execute">, postenId: string) {
  const { rows } = await tx.execute<{ id: string }>(sql`
    SELECT g.id FROM fonds_ausgleich_anteil a JOIN fonds_ausgleich g ON g.id = a.ausgleich_id
    WHERE a.posten_id = ${postenId} AND g.storniert_ausgleich_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM fonds_ausgleich s WHERE s.storniert_ausgleich_id = g.id)
    LIMIT 1`);
  if (rows.length) throw new Fachfehler(409, "booking_in_equalization", "A posted equalization for a later closing includes this booking. Reverse the equalization first.");
}

/**
 * Ein Abruf oder eine Kostenbuchung mit Valuta vor dem Wirksamkeitsdatum eines Closings mit gültigem Ausgleich würde nach den alten Zusagen
 * verteilt und nie ausgeglichen; das lehnt die Buchung ab.
 */
export async function pruefeValutaNachAusgleich(tx: Pick<Tx, "execute">, fondsId: string, valuta: string) {
  const { rows } = await tx.execute<{ wirksamAm: string }>(sql`
    SELECT c.wirksam_am::text AS "wirksamAm" FROM fonds_ausgleich g JOIN fonds_closing c ON c.id = g.closing_id
    WHERE g.fonds_id = ${fondsId} AND c.wirksam_am > ${valuta}::date AND g.storniert_ausgleich_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM fonds_ausgleich s WHERE s.storniert_ausgleich_id = g.id)
    ORDER BY c.wirksam_am DESC LIMIT 1`);
  if (rows[0]) {
    throw new Fachfehler(409, "booking_before_equalization", `An equalization has been posted for the closing effective ${rows[0].wirksamAm}. Capital calls and cost entries before that date can no longer be booked; reverse the equalization first.`);
  }
}

/** Prüft das Closing: vorhanden, Art Closing, nicht storniert, der letzte gültige Vorgang des Fonds. */
async function ladeClosing(tx: Tx, fondsId: string, closingId: string) {
  const [closing] = await tx.select().from(fondsClosing).where(and(eq(fondsClosing.id, closingId), eq(fondsClosing.fondsId, fondsId)));
  if (!closing) throw new Fachfehler(404, "lp_closing_not_found", "Closing not found.");
  const [storno] = await tx.select({ id: fondsClosingStorno.closingId }).from(fondsClosingStorno).where(eq(fondsClosingStorno.closingId, closingId));
  if (storno) throw new Fachfehler(409, "lp_closing_reversed", "The closing has already been reversed.");
  if (closing.art !== "closing") throw new Fachfehler(409, "equalization_closing_only", "An equalization is only possible for a closing, not for a reduction or withdrawal.");
  if ((await letzterVorgang(tx, fondsId)) !== closingId) {
    throw new Fachfehler(409, "equalization_closing_not_latest", "An equalization is only possible for the last closing that has not been reversed; later closings or commitment changes build on it.");
  }
  return closing;
}

const ungueltig = (feld: string, code: string, meldung: string) =>
  new Fachfehler(400, "invalid_input", "The input is invalid.", { felder: [{ feld, code, meldung }] });

export interface AusgleichsRechnung {
  closing: { id: string; wirksamAm: string };
  /** Zahlungen der Nachzahlenden (Kapital und Zins). */
  betrag: string;
  investoren: { organisationId: string; investor: string; zusage: string; ausgleichKapital: string; ausgleichKosten: string; ausgleichszins: string; zahlung: string; ausgleichVereinbart: string | null }[];
  ausgleichsposten: { id: string; art: "abruf" | "kosten"; valuta: string; betrag: string; zinsFormel: string | null; ausgleichsteile: { organisationId: string; ausgleichsdifferenz: string; ausgleichszins: string }[] }[];
  schritte: Rechenschritt[];
}

/** Rechnet den Ausgleich eines Closings aus den gebuchten Daten (lesend; die Buchung rechnet in ihrer Transaktion genauso). */
export async function rechneAusgleich(tx: Tx, fondsId: string, e: AusgleichsEingabe): Promise<AusgleichsRechnung> {
  const closing = await ladeClosing(tx, fondsId, e.closingId);
  if ((await gueltigeAusgleiche(tx, fondsId, closing.id)).length) throw new Fachfehler(409, "equalization_exists", "An equalization has already been posted for this closing.");
  const w = closing.wirksamAm;
  if (e.valuta < w) throw ungueltig("valuta", "equalization_before_closing", `The value date must not be before the effective date of the closing (${w}).`);
  if (e.zinsvorgabe) {
    if (e.zinsvorgabe.bis < w) throw ungueltig("zinsvorgabe.bis", "interest_end_before_closing", `The end of the interest period must not be before the effective date of the closing (${w}).`);
    if (e.zinsvorgabe.ab && e.zinsvorgabe.ab > e.zinsvorgabe.bis) throw ungueltig("zinsvorgabe.ab", "interest_start_after_end", "The start of the interest period must not be after its end.");
  }

  const nach = (await ladeVerteilungsgrundlagen(tx, fondsId)).zum(w);
  if (nach.gewichte.length === 0) throw new Fachfehler(409, "equalization_nothing", "There is nothing to equalize for this closing.");
  // Heutiger Stand ohne Stichtagsgrenze: Ein Abruf oder eine Kostenbuchung, die inzwischen storniert ist, gehört nicht zu den Posten.
  const stand = await ladeKapitalstand(tx, fondsId, "9999-12-31");
  const frueher = new Map<string, Decimal>();
  for (const a of stand.ausgleich.anteile) if (a.postenArt === "abruf") frueher.set(a.postenId + a.organisationId, (frueher.get(a.postenId + a.organisationId) ?? new Decimal(0)).plus(a.betrag));
  const teileAus = (id: string, teile: string[], mitFrueheren: boolean) => Object.fromEntries(stand.zeichnungen
    .map((z, i) => [z.organisationId, new Decimal(teile[i] ?? 0).plus(mitFrueheren ? (frueher.get(id + z.organisationId) ?? 0) : 0)] as const)
    .filter(([, t]) => !t.isZero()).map(([org, t]) => [org, t.toFixed(2)]));
  const stornierteKosten = new Set(stand.kosten.flatMap((k) => (k.storniertKostenId ? [k.storniertKostenId] : [])));
  const posten: AusgleichsPosten[] = [
    ...stand.bewegungen.filter((b) => b.art === "abruf" && b.valuta < w).map((b) => ({ id: b.id, art: "abruf" as const, valuta: b.valuta, betrag: b.betrag, teile: teileAus(b.id, b.teile, true) })),
    // Die Kostenteile enthalten frühere Ausgleiche bereits (ladeKapitalstand).
    ...stand.kosten.filter((k) => k.valuta < w && !k.storniertKostenId && !stornierteKosten.has(k.id)).map((k) => ({ id: k.id, art: "kosten" as const, valuta: k.valuta, betrag: k.betrag, teile: teileAus(k.id, k.teile, false) })),
  ].sort((a, b) => (a.valuta < b.valuta ? -1 : a.valuta > b.valuta ? 1 : a.id < b.id ? -1 : 1));

  const { wert, schritte } = berechneAusgleich({
    wirksamAm: w,
    zusagenNach: nach.zeichnungen.map((z, i) => ({ organisationId: z.organisationId, zusage: nach.gewichte[i]! })),
    posten,
    zins: e.zinsvorgabe ? { satz: e.zinsvorgabe.satz, methode: e.zinsvorgabe.methode, bis: e.zinsvorgabe.bis, basis: e.zinsvorgabe.basis, ab: e.zinsvorgabe.ab ?? undefined } : null,
  });
  if (wert.investoren.every((i) => i.kapital.isZero() && i.kosten.isZero() && i.zins.isZero())) {
    throw new Fachfehler(409, "equalization_nothing", "There is nothing to equalize for this closing: no capital calls or cost entries before the effective date need to be reallocated.");
  }
  // Bisherige Investoren mit offenen Abrufbeträgen: Die Minderung ihres Eingezahlten ginge über das tatsächlich Gezahlte hinaus.
  const mitOffenem = wert.investoren.filter((i) => i.kapital.isNegative() && !new Decimal(stand.jeLp.get(i.organisationId)?.offen ?? 0).isZero());
  if (mitOffenem.length) {
    throw new Fachfehler(409, "equalization_open_calls", "Investors who receive an equalization still have open amounts from capital calls. Record their payments first.", { organisationIds: mitOffenem.map((i) => i.organisationId) });
  }
  const vereinbart = new Map((await tx.select({ organisationId: fondsClosingZusage.organisationId, betrag: fondsClosingZusage.ausgleichBetrag }).from(fondsClosingZusage).where(eq(fondsClosingZusage.closingId, closing.id))).map((z) => [z.organisationId, z.betrag]));
  const zusage = new Map(nach.zeichnungen.map((z) => [z.organisationId, z]));
  const betrag = wert.investoren.reduce((s, i) => (i.zahlung.greaterThan(0) ? s.plus(i.zahlung) : s), new Decimal(0));
  return {
    closing: { id: closing.id, wirksamAm: w },
    betrag: betrag.toFixed(2),
    investoren: wert.investoren.map((i) => ({
      organisationId: i.organisationId,
      investor: zusage.get(i.organisationId)?.investor ?? "",
      zusage: zusage.get(i.organisationId)?.zusage ?? "0.00",
      ausgleichKapital: i.kapital.toFixed(2),
      ausgleichKosten: i.kosten.toFixed(2),
      ausgleichszins: i.zins.toFixed(2),
      zahlung: i.zahlung.toFixed(2),
      ausgleichVereinbart: vereinbart.get(i.organisationId) ?? null,
    })),
    ausgleichsposten: wert.posten.map((p) => ({
      id: p.id,
      art: p.art,
      valuta: p.valuta,
      betrag: posten.find((x) => x.id === p.id)!.betrag.toString(),
      zinsFormel: p.zinsFormel,
      ausgleichsteile: Object.keys(p.differenz).filter((org) => !p.differenz[org]!.isZero() || !p.zins[org]!.isZero())
        .map((org) => ({ organisationId: org, ausgleichsdifferenz: p.differenz[org]!.toFixed(2), ausgleichszins: p.zins[org]!.toFixed(2) })),
    })),
    schritte,
  };
}

/** Bucht den Ausgleich (bei der Probe und bei der letzten Freigabe des Entwurfs). */
export async function bucheAusgleich(tx: Tx, protokoll: Protokollant, fondsId: string, e: AusgleichsEingabe) {
  await sperreFonds(tx, fondsId);
  const r = await rechneAusgleich(tx, fondsId, e);
  await pruefePeriodensperre(tx, fondsId, e.valuta);
  const [zeile] = await tx.insert(fondsAusgleich).values({
    fondsId,
    closingId: r.closing.id,
    valuta: e.valuta,
    zinsSatz: e.zinsvorgabe ? new Decimal(e.zinsvorgabe.satz).toString() : null,
    zinsMethode: e.zinsvorgabe?.methode ?? null,
    zinsAb: e.zinsvorgabe?.ab ?? null,
    zinsBis: e.zinsvorgabe?.bis ?? null,
    zinsBasis: e.zinsvorgabe?.basis ?? null,
    betrag: r.betrag,
    rechenweg: r.schritte,
    bemerkung: e.bemerkung ?? null,
  }).returning();
  if (!zeile) throw new Error("Ausgleich nicht angelegt");
  const anteile = r.ausgleichsposten.flatMap((p) => p.ausgleichsteile.map((t) => ({ ausgleichId: zeile.id, postenArt: p.art, postenId: p.id, organisationId: t.organisationId, betrag: t.ausgleichsdifferenz, zins: t.ausgleichszins })));
  if (anteile.length) await tx.insert(fondsAusgleichAnteil).values(anteile);
  await protokoll("anlegen", "fonds_ausgleich", zeile.id, null, { ...zeile, anteile });
  return { ...zeile, investoren: r.investoren };
}

/** Storniert einen Ausgleich als Gegenbuchung mit negierten Anteilen; nur solange kein späteres Closing darauf aufbaut. */
export async function storniereAusgleich(tx: Tx, protokoll: Protokollant, fondsId: string, ausgleichId: string, grund: string, gewuenschteValuta: string | undefined) {
  await sperreFonds(tx, fondsId);
  const [original] = await tx.select().from(fondsAusgleich).where(and(eq(fondsAusgleich.id, ausgleichId), eq(fondsAusgleich.fondsId, fondsId)));
  if (!original) throw new Fachfehler(404, "equalization_not_found", "Equalization not found.");
  if (original.storniertAusgleichId) throw new Fachfehler(409, "reversal_not_allowed", "A reversal cannot itself be reversed.");
  const [schon] = await tx.select({ id: fondsAusgleich.id }).from(fondsAusgleich).where(eq(fondsAusgleich.storniertAusgleichId, ausgleichId));
  if (schon) throw new Fachfehler(409, "already_reversed", "The equalization is already reversed.");
  if ((await letzterVorgang(tx, fondsId)) !== original.closingId) {
    throw new Fachfehler(409, "equalization_closing_not_latest", "A later closing or commitment change builds on this equalization. Reverse it first.");
  }
  if (gewuenschteValuta !== undefined && gewuenschteValuta < original.valuta) {
    throw ungueltig("valuta", "reversal_before_original", `The value date of the reversal must not be before that of the original (${original.valuta})`);
  }
  const heutigerTag = heute();
  const valuta = gewuenschteValuta ?? (heutigerTag > original.valuta ? heutigerTag : original.valuta);
  await pruefePeriodensperre(tx, fondsId, valuta);
  const [storno] = await tx.insert(fondsAusgleich).values({
    fondsId, closingId: original.closingId, valuta, zinsSatz: original.zinsSatz, zinsMethode: original.zinsMethode, zinsAb: original.zinsAb, zinsBis: original.zinsBis,
    zinsBasis: original.zinsBasis, betrag: new Decimal(original.betrag).neg().toFixed(2), rechenweg: null, bemerkung: (await bemerkungenFuer(tx, protokoll)).storno(grund), storniertAusgleichId: original.id,
  }).returning();
  if (!storno) throw new Error("Storno nicht angelegt");
  const anteile = await tx.select().from(fondsAusgleichAnteil).where(eq(fondsAusgleichAnteil.ausgleichId, original.id));
  if (anteile.length) {
    await tx.insert(fondsAusgleichAnteil).values(anteile.map((a) => ({
      ausgleichId: storno.id, postenArt: a.postenArt, postenId: a.postenId, organisationId: a.organisationId,
      betrag: new Decimal(a.betrag).neg().toFixed(2), zins: new Decimal(a.zins).neg().toFixed(2),
    })));
  }
  await protokoll("storno", "fonds_ausgleich", original.id, original, { grund, stornoAusgleichId: storno.id });
  await protokoll("anlegen", "fonds_ausgleich", storno.id, null, storno);
  return { storno, original };
}

/** Summen eines Ausgleichs je Investor aus seinen Anteilen (Kapital, umverteilte Kosten, Zins und Zahlung), sortiert nach Organisation. */
export async function ausgleichJeInvestor(tx: Pick<Tx, "select">, ausgleichId: string) {
  const anteile = await tx.select().from(fondsAusgleichAnteil).where(eq(fondsAusgleichAnteil.ausgleichId, ausgleichId));
  const je = new Map<string, { kapital: Decimal; kosten: Decimal; zins: Decimal }>();
  for (const a of anteile) {
    const s = je.get(a.organisationId) ?? { kapital: new Decimal(0), kosten: new Decimal(0), zins: new Decimal(0) };
    if (a.postenArt === "abruf") s.kapital = s.kapital.plus(a.betrag);
    else s.kosten = s.kosten.plus(a.betrag);
    s.zins = s.zins.plus(a.zins);
    je.set(a.organisationId, s);
  }
  return [...je].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([organisationId, s]) => ({
    organisationId, kapital: s.kapital.toFixed(2), kosten: s.kosten.toFixed(2), zins: s.zins.toFixed(2), zahlung: s.kapital.plus(s.zins).toFixed(2),
  }));
}

type AusgleichZeile = FondsAusgleich;

/**
 * Übersicht für die Oberfläche: die Closings des Fonds (Art Closing, älteste zuerst) mit Zusagen und vereinbartem Ausgleich, ihren gebuchten
 * Ausgleichen (samt Storno und Mitteilungen) und ob ein neuer Ausgleich möglich ist.
 */
export async function ladeAusgleiche(tx: Tx, fondsId: string) {
  const closings = await tx.select().from(fondsClosing).where(and(eq(fondsClosing.fondsId, fondsId), eq(fondsClosing.art, "closing"))).orderBy(asc(fondsClosing.wirksamAm), asc(fondsClosing.erfasstAm), asc(fondsClosing.id));
  if (closings.length === 0) return [];
  const ids = closings.map((c) => c.id);
  const stornos = new Set((await tx.select({ id: fondsClosingStorno.closingId }).from(fondsClosingStorno).where(inArray(fondsClosingStorno.closingId, ids))).map((s) => s.id));
  const zeilen: AusgleichZeile[] = await tx.select().from(fondsAusgleich).where(and(eq(fondsAusgleich.fondsId, fondsId), inArray(fondsAusgleich.closingId, ids))).orderBy(asc(fondsAusgleich.erfasstAm), asc(fondsAusgleich.id));
  const stornoVon = new Map(zeilen.filter((z) => z.storniertAusgleichId).map((z) => [z.storniertAusgleichId!, z]));
  const originale = zeilen.filter((z) => !z.storniertAusgleichId);
  const mitteilungen = originale.length
    ? await tx.select({ id: fondsAusgleichMitteilung.id, ausgleichId: fondsAusgleichMitteilung.ausgleichId, organisationId: fondsAusgleichMitteilung.organisationId, dateiName: fondsAusgleichMitteilung.dateiName })
      .from(fondsAusgleichMitteilung).where(inArray(fondsAusgleichMitteilung.ausgleichId, originale.map((o) => o.id)))
    : [];
  const entwuerfe = await tx.select({ id: kapitalbuchungEntwurf.id, art: kapitalbuchungEntwurf.art, bezugId: kapitalbuchungEntwurf.bezugId }).from(kapitalbuchungEntwurf)
    .where(and(eq(kapitalbuchungEntwurf.fondsId, fondsId), eq(kapitalbuchungEntwurf.status, "entwurf"), inArray(kapitalbuchungEntwurf.art, ["fonds_ausgleich", "fonds_ausgleich_storno"])));
  const letzter = await letzterVorgang(tx, fondsId);
  const eintrag = (o: AusgleichZeile, investoren: Awaited<ReturnType<typeof ausgleichJeInvestor>>) => {
    const storno = stornoVon.get(o.id);
    return {
      id: o.id,
      closingId: o.closingId,
      valuta: o.valuta,
      betrag: o.betrag,
      zinsvorgabe: o.zinsSatz === null ? null : { satz: new Decimal(o.zinsSatz).toString(), methode: o.zinsMethode, ab: o.zinsAb, bis: o.zinsBis, basis: o.zinsBasis },
      bemerkung: o.bemerkung,
      schritte: o.rechenweg ?? [],
      investoren: investoren.map((i) => ({ organisationId: i.organisationId, investor: namen.get(i.organisationId) ?? null, ausgleichKapital: i.kapital, ausgleichKosten: i.kosten, ausgleichszins: i.zins, zahlung: i.zahlung })),
      storniert: storno ? { valuta: storno.valuta, grund: (storno.bemerkung ?? "").replace(/^Storno: /, "") } : null,
      stornoWartet: entwuerfe.some((e) => e.art === "fonds_ausgleich_storno" && e.bezugId === o.id),
      stornierbar: !storno && letzter === o.closingId,
      mitteilungen: mitteilungen.filter((m) => m.ausgleichId === o.id).map(({ ausgleichId: _a, ...m }) => m),
      erfasstAm: o.erfasstAm.toISOString(),
    };
  };
  const ausgleiche: ReturnType<typeof eintrag>[] = [];
  const jeAusgleich = new Map<string, Awaited<ReturnType<typeof ausgleichJeInvestor>>>();
  for (const o of originale) jeAusgleich.set(o.id, await ausgleichJeInvestor(tx, o.id));
  const orgIds = [...new Set([...jeAusgleich.values()].flatMap((l) => l.map((i) => i.organisationId)))];
  const namen = new Map(orgIds.length ? (await tx.select({ id: organisation.id, name: organisation.name }).from(organisation).where(inArray(organisation.id, orgIds))).map((o) => [o.id, o.name]) : []);
  for (const o of originale) ausgleiche.push(eintrag(o, jeAusgleich.get(o.id)!));
  return closings.map((c) => {
    const eigene = ausgleiche.filter((a) => a.closingId === c.id);
    const entwurf = entwuerfe.find((e) => e.art === "fonds_ausgleich" && e.bezugId === c.id);
    return {
      id: c.id,
      wirksamAm: c.wirksamAm,
      bemerkung: c.bemerkung,
      storniert: stornos.has(c.id),
      ausgleiche: eigene,
      entwurfId: entwurf?.id ?? null,
      /** Ein neuer Ausgleich ist möglich: letzter gültiger Vorgang, nicht storniert, ohne gültigen Ausgleich und ohne offenen Entwurf. */
      ausgleichMoeglich: !stornos.has(c.id) && letzter === c.id && !entwurf && eigene.every((a) => a.storniert !== null),
    };
  });
}
