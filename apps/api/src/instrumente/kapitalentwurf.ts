import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { fonds, fondsKostenAnteil, kapitalbuchungEntwurf, type kapitalbuchungArt } from "@carraway/db";
import { ausgleichJeInvestor, bucheAusgleich, pruefePostenOhneAusgleich, pruefeValutaNachAusgleich, storniereAusgleich, type AusgleichsEingabe } from "../kapital/ausgleich";
import { bucheKosten, storniereKosten, type KostenEingabe } from "../kapital/fondskosten";
import { Fachfehler } from "../fehler";
import type { Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { verlangeAnderenAkteur } from "./bewertung";
import { bucheFondsbewegung, ladeGebuchteBewegungsaufteilung, sperreFonds, storniereFondsbewegung, type BewegungEingabe } from "./fondsbewegung";
import { bucheLpZahlung } from "./lp-zahlung";

/**
 * Vier-Augen-Freigabe für Kapitalbuchungen (Issue #611). Abruf, Ausschüttung, Zahlungseingang, Kosten, Ausgleich bei weiteren Closings
 * (Issue #615) und jedes Storno entstehen als Entwurf. Beim Anlegen prüft eine Probebuchung (in einem Savepoint, danach zurückgerollt) dieselben Regeln wie die Buchung selbst:
 * Periodensperre, Zeichnungskapital, offene Zahlungen. Die letzte Freigabe bucht mit derselben Funktion; dabei gelten die Regeln erneut.
 * Freigeben dürfen nur Personen, die den Entwurf weder angelegt noch geändert haben; mit zwei Freigaben zusätzlich zwei verschiedene.
 * Vor der letzten Freigabe zählt ein Entwurf nirgends: Kapitalkonten, Kennzahlen, Mitteilungen und Exporte lesen nur die Buchungstabellen.
 */

export type KapitalbuchungArt = (typeof kapitalbuchungArt.enumValues)[number];
export type StornoEingabe = { grund: string; valuta?: string | undefined };
export type ZahlungEingabe = { organisationId: string; valuta: string; betrag: string; belegreferenz?: string | null | undefined };
export type ZahlungsStornoEingabe = { zahlungId: string; valuta: string; grund: string };

export type EntwurfEingabe =
  | { art: "fondsbewegung"; bezugId?: null; eingabe: BewegungEingabe }
  | { art: "fondsbewegung_storno"; bezugId: string; eingabe: StornoEingabe }
  | { art: "lp_zahlung"; bezugId: string; eingabe: ZahlungEingabe }
  | { art: "lp_zahlung_storno"; bezugId: string; eingabe: ZahlungsStornoEingabe & { bewegungId: string } }
  | { art: "fonds_kosten"; bezugId?: null; eingabe: KostenEingabe }
  | { art: "fonds_kosten_storno"; bezugId: string; eingabe: StornoEingabe }
  /** Ausgleich bei einem weiteren Closing (Issue #615); `bezugId` ist das Closing. */
  | { art: "fonds_ausgleich"; bezugId: string; eingabe: AusgleichsEingabe }
  | { art: "fonds_ausgleich_storno"; bezugId: string; eingabe: StornoEingabe };

/** `zeile`: das Ergebnis der Buchungsfunktion (gebuchte Zeile oder Storno mit Original). */
type Ergebnis = { id: string; valuta: string; betrag: string; zeile: unknown };
/** Valuta, Betrag und Aufteilung je Investor einer Buchung: was die Freigebenden sehen und was die letzte Freigabe buchen muss. */
export type Pruefwerte = {
  valuta: string;
  betrag: string | null;
  aufteilung: { organisationId: string; betrag: string }[];
  /** Ausgleich (Issue #615): Kapital, umverteilte Kosten und Zins je Investor; die Aufteilung ist dort die Zahlung (Kapital und Zins). */
  ausgleich?: { organisationId: string; ausgleichKapital: string; ausgleichKosten: string; ausgleichszins: string }[];
};
type Entwurf = typeof kapitalbuchungEntwurf.$inferSelect;

const STORNO_ARTEN = new Set<KapitalbuchungArt>(["fondsbewegung_storno", "lp_zahlung_storno", "fonds_kosten_storno", "fonds_ausgleich_storno"]);

/** Führt die Buchung aus, die der Entwurf beschreibt (bei der Probe und bei der letzten Freigabe). */
async function fuehreAus(tx: Tx, protokoll: Protokollant, fondsId: string, e: EntwurfEingabe): Promise<Ergebnis> {
  switch (e.art) {
    case "fondsbewegung": {
      const z = await bucheFondsbewegung(tx, protokoll, fondsId, e.eingabe);
      if (z.art === "abruf") await pruefeValutaNachAusgleich(tx, fondsId, z.valuta);
      return { id: z.id, valuta: z.valuta, betrag: z.betrag, zeile: z };
    }
    case "fondsbewegung_storno": {
      // Ein Abruf, den ein gebuchter Ausgleich neu verteilt hat, bleibt stehen (Issue #615).
      await pruefePostenOhneAusgleich(tx, e.bezugId);
      const z = await storniereFondsbewegung(tx, protokoll, e.bezugId, e.eingabe.grund, e.eingabe.valuta, fondsId);
      return { id: z.storno.id, valuta: z.storno.valuta, betrag: z.storno.betrag, zeile: z };
    }
    case "lp_zahlung": {
      const z = await bucheLpZahlung(tx, protokoll, e.bezugId, e.eingabe, fondsId);
      return { id: z.id, valuta: z.valuta, betrag: z.betrag, zeile: z };
    }
    case "lp_zahlung_storno": {
      const { bewegungId, ...storno } = e.eingabe;
      // Zahlungen auf einen ausgeglichenen Abruf bleiben stehen; das Eingezahlte der Empfänger wurde bereits gemindert (Issue #615).
      await pruefePostenOhneAusgleich(tx, bewegungId);
      const z = await bucheLpZahlung(tx, protokoll, bewegungId, storno, fondsId);
      return { id: z.id, valuta: z.valuta, betrag: z.betrag, zeile: z };
    }
    case "fonds_kosten": {
      const z = await bucheKosten(tx, protokoll, fondsId, e.eingabe);
      await pruefeValutaNachAusgleich(tx, fondsId, z.valuta);
      return { id: z.id, valuta: z.valuta, betrag: z.betrag, zeile: z };
    }
    case "fonds_kosten_storno": {
      await pruefePostenOhneAusgleich(tx, e.bezugId);
      const z = await storniereKosten(tx, protokoll, fondsId, e.bezugId, e.eingabe.grund, e.eingabe.valuta);
      return { id: z.storno.id, valuta: z.storno.valuta, betrag: z.storno.betrag, zeile: z };
    }
    case "fonds_ausgleich": {
      if (e.eingabe.closingId !== e.bezugId) throw new Error("Ausgleich: Closing des Entwurfs passt nicht");
      const z = await bucheAusgleich(tx, protokoll, fondsId, e.eingabe);
      return { id: z.id, valuta: z.valuta, betrag: z.betrag, zeile: z };
    }
    case "fonds_ausgleich_storno": {
      const z = await storniereAusgleich(tx, protokoll, fondsId, e.bezugId, e.eingabe.grund, e.eingabe.valuta);
      return { id: z.storno.id, valuta: z.storno.valuta, betrag: z.storno.betrag, zeile: z };
    }
  }
}

/** Liest die Aufteilung der eben gebuchten Zeile (in derselben Transaktion), sortiert nach Investor. */
async function pruefwerteVon(tx: Tx, e: EntwurfEingabe, ergebnis: Ergebnis): Promise<Pruefwerte> {
  let aufteilung: { organisationId: string; betrag: string }[];
  switch (e.art) {
    case "fondsbewegung":
    case "fondsbewegung_storno": {
      const zeile = (e.art === "fondsbewegung" ? ergebnis.zeile : (ergebnis.zeile as { storno: unknown }).storno) as Parameters<typeof ladeGebuchteBewegungsaufteilung>[1];
      aufteilung = (await ladeGebuchteBewegungsaufteilung(tx, zeile)).aufteilung.map((a) => ({ organisationId: a.organisationId, betrag: a.betrag }));
      break;
    }
    case "lp_zahlung":
    case "lp_zahlung_storno": {
      const zeile = ergebnis.zeile as { organisationId: string; betrag: string };
      aufteilung = [{ organisationId: zeile.organisationId, betrag: zeile.betrag }];
      break;
    }
    case "fonds_kosten":
    case "fonds_kosten_storno":
      aufteilung = await tx.select({ organisationId: fondsKostenAnteil.organisationId, betrag: fondsKostenAnteil.betrag }).from(fondsKostenAnteil).where(eq(fondsKostenAnteil.kostenId, ergebnis.id));
      break;
    case "fonds_ausgleich":
    case "fonds_ausgleich_storno": {
      // Je Investor die Zahlung (Kapital und Zins) als Aufteilung, dazu Kapital, Kosten und Zins einzeln: auch eine Verschiebung zwischen
      // ihnen bei gleicher Zahlung lässt die Freigabe scheitern.
      const je = await ausgleichJeInvestor(tx, ergebnis.id);
      return {
        valuta: ergebnis.valuta,
        betrag: ergebnis.betrag,
        aufteilung: je.map((a) => ({ organisationId: a.organisationId, betrag: a.zahlung })),
        ausgleich: je.map((a) => ({ organisationId: a.organisationId, ausgleichKapital: a.kapital, ausgleichKosten: a.kosten, ausgleichszins: a.zins })),
      };
    }
  }
  aufteilung.sort((a, b) => (a.organisationId < b.organisationId ? -1 : a.organisationId > b.organisationId ? 1 : 0));
  return { valuta: ergebnis.valuta, betrag: ergebnis.betrag, aufteilung };
}

const gleich = (a: Pruefwerte, b: Pruefwerte) =>
  a.valuta === b.valuta && a.betrag === b.betrag && a.aufteilung.length === b.aufteilung.length &&
  a.aufteilung.every((x, i) => x.organisationId === b.aufteilung[i]!.organisationId && x.betrag === b.aufteilung[i]!.betrag) &&
  // Feldweise, denn jsonb ordnet die Schlüssel beim Speichern um.
  (a.ausgleich ?? []).length === (b.ausgleich ?? []).length &&
  (a.ausgleich ?? []).every((x, i) => {
    const y = b.ausgleich![i]!;
    return x.organisationId === y.organisationId && x.ausgleichKapital === y.ausgleichKapital && x.ausgleichKosten === y.ausgleichKosten && x.ausgleichszins === y.ausgleichszins;
  });

class Probe extends Error {
  constructor(readonly ergebnis: Ergebnis & { pruefwerte: Pruefwerte }) {
    super("Probebuchung");
  }
}

/** Bucht probeweise in einem Savepoint und rollt zurück: dieselben Prüfungen wie die echte Buchung, ohne Spuren. */
async function probiere(tx: Tx, akteur: string, fondsId: string, e: EntwurfEingabe): Promise<Ergebnis & { pruefwerte: Pruefwerte }> {
  const still: Protokollant = Object.assign(async () => {}, { akteur, mehrere: async () => {} });
  try {
    await tx.transaction(async (sp) => {
      const ergebnis = await fuehreAus(sp as unknown as Tx, still, fondsId, e);
      throw new Probe({ ...ergebnis, pruefwerte: await pruefwerteVon(sp as unknown as Tx, e, ergebnis) });
    });
  } catch (fehler) {
    if (fehler instanceof Probe) return fehler.ergebnis;
    throw fehler;
  }
  throw new Error("Probebuchung ohne Ergebnis");
}

export async function benoetigteKapitalfreigaben(tx: Tx, fondsId: string, schreiben = false): Promise<1 | 2> {
  const abfrage = tx.select({ anzahl: fonds.kapitalfreigaben }).from(fonds).where(eq(fonds.id, fondsId));
  const [regel] = await (schreiben ? abfrage.for("share") : abfrage);
  return regel?.anzahl === 1 ? 1 : 2;
}

async function pruefeOffenesStorno(tx: Tx, e: EntwurfEingabe, ausser?: string) {
  if (!STORNO_ARTEN.has(e.art) || !e.bezugId) return;
  const offen = await tx.select({ id: kapitalbuchungEntwurf.id }).from(kapitalbuchungEntwurf)
    .where(and(eq(kapitalbuchungEntwurf.art, e.art), eq(kapitalbuchungEntwurf.bezugId, e.bezugId), eq(kapitalbuchungEntwurf.status, "entwurf")));
  if (offen.some((o) => o.id !== ausser)) throw new Fachfehler(409, "reversal_draft_exists", "A reversal of this booking is already waiting for approval.");
}

/** Höchstens ein offener Entwurf eines Ausgleichs je Closing (Issue #615). */
async function pruefeOffenenAusgleich(tx: Tx, e: EntwurfEingabe) {
  if (e.art !== "fonds_ausgleich") return;
  const [offen] = await tx.select({ id: kapitalbuchungEntwurf.id }).from(kapitalbuchungEntwurf)
    .where(and(eq(kapitalbuchungEntwurf.art, "fonds_ausgleich"), eq(kapitalbuchungEntwurf.bezugId, e.bezugId), eq(kapitalbuchungEntwurf.status, "entwurf"))).limit(1);
  if (offen) throw new Fachfehler(409, "equalization_draft_exists", "An equalization for this closing is already waiting for approval.");
}

/** Hält die bei der Probe ermittelte Valuta eines Stornos fest, damit eine spätere Freigabe nicht mit einem anderen Tag bucht. */
function festgeschrieben(e: EntwurfEingabe, probe: Ergebnis): EntwurfEingabe {
  if (e.art === "fondsbewegung_storno" || e.art === "fonds_kosten_storno" || e.art === "fonds_ausgleich_storno") return { ...e, eingabe: { ...e.eingabe, valuta: probe.valuta } };
  return e;
}

/** Legt einen Entwurf an; Rechte prüft die Tabelle, Buchbarkeit prüft die Probe. */
export async function legeKapitalentwurfAn(tx: Tx, protokoll: Protokollant, fondsId: string, e: EntwurfEingabe) {
  await sperreFonds(tx, fondsId);
  await pruefeOffenesStorno(tx, e);
  await pruefeOffenenAusgleich(tx, e);
  const probe = await probiere(tx, protokoll.akteur, fondsId, e);
  const fest = festgeschrieben(e, probe);
  const [neu] = await tx.insert(kapitalbuchungEntwurf).values({
    fondsId,
    art: fest.art,
    bezugId: fest.bezugId ?? null,
    eingabe: fest.eingabe as Record<string, unknown>,
    valuta: probe.valuta,
    betrag: probe.betrag,
    pruefwerte: probe.pruefwerte,
    erstelltVon: protokoll.akteur,
  }).returning();
  if (!neu) throw new Error("Entwurf nicht angelegt");
  await protokoll("anlegen", "kapitalbuchung_entwurf", neu.id, null, neu);
  return { entwurf: neu, vorschau: probe.zeile };
}

async function ladeOffen(tx: Tx, fondsId: string, entwurfId: string) {
  const [vorher] = await tx.select().from(kapitalbuchungEntwurf).where(eq(kapitalbuchungEntwurf.id, entwurfId)).for("update");
  if (!vorher || vorher.fondsId !== fondsId) throw new Fachfehler(404, "capital_draft_not_found", "Draft booking not found.");
  if (vorher.status !== "entwurf") throw new Fachfehler(409, "capital_draft_status_invalid", `The draft has the status "${vorher.status}".`, { status: vorher.status });
  return vorher;
}

const alsEingabe = (z: Entwurf) => ({ art: z.art, bezugId: z.bezugId, eingabe: z.eingabe }) as EntwurfEingabe;

/** Alle, die den Entwurf angelegt oder geändert haben. */
export const urheberVon = (z: Pick<Entwurf, "erstelltVon" | "entwurfUrheber">) => [...new Set([z.erstelltVon, ...z.entwurfUrheber])];

/**
 * Gibt einen Entwurf frei. Mit einer geforderten Freigabe bucht sie sofort; mit zwei hält die erste nur fest, die zweite (andere Person)
 * bucht. Scheitert die Buchung (etwa Periodensperre oder Zeichnungskapital), bleibt der Entwurf offen.
 */
export async function gibKapitalentwurfFrei(tx: Tx, protokoll: Protokollant, fondsId: string, entwurfId: string) {
  // Zuerst die Fondszeile sperren (wie jede Buchung): gleichzeitige Freigaben laufen nacheinander statt in eine Verklemmung.
  const f = await sperreFonds(tx, fondsId);
  const vorher = await ladeOffen(tx, fondsId, entwurfId);
  for (const person of urheberVon(vorher)) verlangeAnderenAkteur(person, protokoll.akteur);
  const anzahl = f.kapitalfreigaben === 1 ? 1 : 2;
  if (vorher.freigaben.some(({ von }) => von === protokoll.akteur)) {
    throw new Fachfehler(409, "four_eyes_violated", "The second approval must come from a different approver.");
  }
  const am = new Date();
  const freigaben = [...vorher.freigaben, { von: protokoll.akteur, am: am.toISOString() }];
  if (freigaben.length < anzahl) {
    const [teil] = await tx.update(kapitalbuchungEntwurf).set({ freigaben }).where(eq(kapitalbuchungEntwurf.id, entwurfId)).returning();
    await protokoll("teilfreigeben", "kapitalbuchung_entwurf", entwurfId, vorher, teil);
    return { entwurf: teil!, buchung: null };
  }
  const ergebnis = await fuehreAus(tx, protokoll, fondsId, alsEingabe(vorher));
  // Die Buchung muss genau das ergeben, was die Freigebenden gesehen haben. Sonst rollt die Transaktion zurück, der Entwurf bleibt offen.
  if (!gleich(await pruefwerteVon(tx, alsEingabe(vorher), ergebnis), vorher.pruefwerte)) {
    throw new Fachfehler(409, "capital_draft_outdated", "The booking would differ from the draft as reviewed (amount, value date or allocation per investor). Discard the draft and record it again.");
  }
  const [nachher] = await tx.update(kapitalbuchungEntwurf)
    .set({ status: "freigegeben", freigaben, freigegebenVon: protokoll.akteur, freigegebenAm: am, ergebnisId: ergebnis.id, valuta: ergebnis.valuta, betrag: ergebnis.betrag })
    .where(eq(kapitalbuchungEntwurf.id, entwurfId)).returning();
  await protokoll("freigeben", "kapitalbuchung_entwurf", entwurfId, vorher, nachher);
  return { entwurf: nachher!, buchung: ergebnis.zeile };
}

/** Verwirft einen offenen Entwurf; er bleibt mit Grund im Verlauf. */
export async function verwirfKapitalentwurf(tx: Tx, protokoll: Protokollant, fondsId: string, entwurfId: string, grund: string | null) {
  await sperreFonds(tx, fondsId);
  const vorher = await ladeOffen(tx, fondsId, entwurfId);
  const [nachher] = await tx.update(kapitalbuchungEntwurf)
    .set({ status: "verworfen", verworfenVon: protokoll.akteur, verworfenAm: new Date(), verwurfGrund: grund })
    .where(eq(kapitalbuchungEntwurf.id, entwurfId)).returning();
  await protokoll("verwerfen", "kapitalbuchung_entwurf", entwurfId, vorher, nachher);
  return nachher!;
}

/**
 * Ändert einen offenen Entwurf eines Abrufs oder einer Ausschüttung. Wer ändert, wird Urheber; frühere Urheber bleiben in der Liste und
 * dürfen nicht freigeben. Bisherige Teilfreigaben entfallen, weil sie sich auf den alten Inhalt bezogen.
 */
export async function aendereKapitalentwurf(tx: Tx, protokoll: Protokollant, fondsId: string, entwurfId: string, aenderung: Partial<BewegungEingabe>) {
  await sperreFonds(tx, fondsId);
  const vorher = await ladeOffen(tx, fondsId, entwurfId);
  if (vorher.art !== "fondsbewegung") throw new Fachfehler(409, "capital_draft_not_editable", "Only drafts of capital calls and distributions can be changed.");
  const alt = vorher.eingabe as unknown as BewegungEingabe;
  const eingabe: BewegungEingabe = { ...alt, ...Object.fromEntries(Object.entries(aenderung).filter(([, w]) => w !== undefined)) };
  const probe = await probiere(tx, protokoll.akteur, fondsId, { art: "fondsbewegung", eingabe });
  const urheber = urheberVon(vorher).filter((p) => p !== protokoll.akteur);
  const [nachher] = await tx.update(kapitalbuchungEntwurf)
    .set({ eingabe: eingabe as unknown as Record<string, unknown>, valuta: probe.valuta, betrag: probe.betrag, pruefwerte: probe.pruefwerte, erstelltVon: protokoll.akteur, entwurfUrheber: urheber, freigaben: [] })
    .where(eq(kapitalbuchungEntwurf.id, entwurfId)).returning();
  await protokoll("aendern", "kapitalbuchung_entwurf", entwurfId, vorher, nachher);
  return nachher!;
}

/** Entwürfe eines Fonds, neueste zuerst; ohne `alle` nur die offenen. */
export async function ladeKapitalentwuerfe(tx: Pick<Tx, "select">, fondsId: string, optionen: { alle?: boolean; arten?: KapitalbuchungArt[] } = {}) {
  const bedingungen = [eq(kapitalbuchungEntwurf.fondsId, fondsId)];
  if (!optionen.alle) bedingungen.push(eq(kapitalbuchungEntwurf.status, "entwurf"));
  if (optionen.arten?.length) bedingungen.push(inArray(kapitalbuchungEntwurf.art, optionen.arten));
  return tx.select().from(kapitalbuchungEntwurf).where(and(...bedingungen))
    .orderBy(desc(kapitalbuchungEntwurf.erfasstAm), asc(kapitalbuchungEntwurf.id)).limit(optionen.alle ? 200 : 1000);
}

/** Urheber des Entwurfs, aus dem eine gebuchte Zeile hervorging (Vier-Augen bei den Mitteilungen). */
export async function urheberDerBuchung(tx: Pick<Tx, "select">, ergebnisId: string): Promise<string[] | null> {
  const [z] = await tx.select({ erstelltVon: kapitalbuchungEntwurf.erstelltVon, entwurfUrheber: kapitalbuchungEntwurf.entwurfUrheber })
    .from(kapitalbuchungEntwurf).where(and(eq(kapitalbuchungEntwurf.ergebnisId, ergebnisId), eq(kapitalbuchungEntwurf.status, "freigegeben"))).limit(1);
  return z ? urheberVon(z) : null;
}
