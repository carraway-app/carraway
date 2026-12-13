import { and, asc, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import { beteiligung, beteiligungKennzahlSchwellen, fonds, kennzahlAbfragePosition, kennzahlDefinition, kennzahlWert, type KennzahlAbfrage, type KennzahlDefinition, type KennzahlPflichtBedingung } from "@carraway/db";
import { berechnePortfolioRunway, geltendeWerte, kpiPeriodenart, kpiZeitraumAus } from "@carraway/rechenkern";
import { heute } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { schwellenStatus } from "./schwellen";

export const MITTELABFLUSS = "mittelabfluss_monat";
export const KONTOSTAND = "liquiditaet";

export function monatImQuartal(beginn: string, monat: number) {
  const start = new Date(`${beginn}T00:00:00Z`);
  const schluessel = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + monat - 1, 1)).toISOString().slice(0, 7);
  return kpiZeitraumAus(schluessel)!;
}

export async function ladeAbfragePositionen(tx: Tx, a: Pick<KennzahlAbfrage, "id" | "periodeBeginn" | "periodeEnde">) {
  const positionen = await tx.select({ d: kennzahlDefinition, monat: kennzahlAbfragePosition.monatImQuartal })
    .from(kennzahlAbfragePosition)
    .innerJoin(kennzahlDefinition, eq(kennzahlDefinition.id, kennzahlAbfragePosition.definitionId))
    .where(eq(kennzahlAbfragePosition.abfrageId, a.id))
    .orderBy(asc(kennzahlDefinition.reihenfolge), asc(kennzahlDefinition.schluessel), asc(kennzahlAbfragePosition.monatImQuartal));
  return positionen.map(({ d, monat }) => {
    const periode = monat ? monatImQuartal(a.periodeBeginn, monat) : null;
    return {
      d,
      monat,
      schluessel: monat ? `${d.schluessel}:${monat}` : d.schluessel,
      periodeBeginn: periode?.beginn ?? a.periodeBeginn,
      periodeEnde: periode?.ende ?? a.periodeEnde,
    };
  });
}

type Position = Awaited<ReturnType<typeof ladeAbfragePositionen>>[number];
type AbfrageWert = { id: string; definitionId: string; periodeBeginn: string; periodeEnde: string; wert: string | null };

/**
 * Grund einer bedingten Pflicht (Issues #583, #699). `ausAbfrage`: Der Wert stammt aus dieser Abfrage; sonst ist es der zuletzt bestätigte Ist-Wert bis zum Ende ihres
 * Zeitraums. `stichtag` ist das Ende des Zeitraums dieses Wertes.
 * - `runway`: Runway in Monaten (`wert`) unter der Warnschwelle des Fonds (`warnungMonate`).
 * - `metric`: Die Kennzahl `schluessel` hat mit `wert` ihre kritische Schwelle `critical` erreicht (`direction` wie in den Schwellen: `higher` = höher ist besser).
 */
export type PflichtGrund =
  | { art: "runway"; wert: string; warnungMonate: number; ausAbfrage: boolean; stichtag: string }
  | { art: "metric"; schluessel: string; bezeichnungDe: string; bezeichnungEn: string; einheit: string; typ: KennzahlDefinition["typ"]; wert: string; critical: string; direction: "higher" | "lower"; ausAbfrage: boolean; stichtag: string };

/** Bestätigte Ist-Werte der Beteiligung zu den Schlüsseln bis `bis` (Ende des Zeitraums), je Zeitraum der zuletzt bestätigte. */
async function bestaetigteWerte(tx: Tx, beteiligungId: string, schluessel: string[], bis: string) {
  const zeilen = await tx
    .select({ w: kennzahlWert, schluessel: kennzahlDefinition.schluessel, einheit: kennzahlDefinition.einheit })
    .from(kennzahlWert)
    .innerJoin(kennzahlDefinition, eq(kennzahlDefinition.id, kennzahlWert.definitionId))
    .where(and(eq(kennzahlWert.beteiligungId, beteiligungId), inArray(kennzahlDefinition.schluessel, schluessel), eq(kennzahlWert.status, "bestaetigt"), eq(kennzahlWert.szenario, "ist"), isNull(kennzahlWert.verworfenAm), lte(kennzahlWert.periodeEnde, bis)));
  const alsZeile = zeilen.map((z) => ({ id: z.w.id, schluessel: z.schluessel, periodeBeginn: z.w.periodeBeginn, periodeEnde: z.w.periodeEnde, szenario: z.w.szenario, wert: z.w.wert, status: z.w.status, bestaetigtAm: z.w.bestaetigtAm, folge: z.w.folge, einheit: z.einheit }));
  return [...geltendeWerte(alsZeile).values()].flatMap((w) => (w.wert === null ? [] : [{ ...w, wert: w.wert }]));
}

/** Schwellen einer Kennzahl wie in der Zeitreihe der Beteiligung: eigene Schwellen der Beteiligung vor denen der heute gültigen Katalogversion. */
async function wirksameSchwellen(tx: Tx, beteiligungId: string, schluessel: string) {
  const [eigene] = await tx.select({ thresholds: beteiligungKennzahlSchwellen.thresholds }).from(beteiligungKennzahlSchwellen)
    .where(and(eq(beteiligungKennzahlSchwellen.beteiligungId, beteiligungId), eq(beteiligungKennzahlSchwellen.schluessel, schluessel)));
  const versionen = await tx.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, schluessel)).orderBy(desc(kennzahlDefinition.katalogVersion));
  const tag = heute();
  const katalog = versionen.find((d) => d.gueltigAb <= tag && (d.gueltigBis === null || d.gueltigBis >= tag)) ?? versionen[0];
  if (!katalog) return null;
  return { definition: katalog, regel: eigene ? eigene.thresholds : katalog.thresholds };
}

/**
 * Prüft eine Pflichtbedingung für eine Beteiligung und den Zeitraum bis `periodeEnde`. Maßgeblich ist der Wert aus der Abfrage (`anfrage`, Positionen und Werte dieser
 * Abfrage), sonst der zuletzt bestätigte Ist-Wert. Ein Runway lässt sich nur aus Kontostand und drei Monatsabflüssen berechnen; fehlt etwas, gilt die Bedingung als nicht erfüllt.
 */
export async function pruefePflichtBedingung(
  tx: Tx,
  ziel: { beteiligungId: string; periodeEnde: string },
  bedingung: KennzahlPflichtBedingung,
  anfrage: { positionen: readonly Position[]; werte: readonly AbfrageWert[] } | null,
): Promise<PflichtGrund | null> {
  const ausAnfrage = (anfrage?.werte ?? []).flatMap((w) => {
    const p = anfrage!.positionen.find((x) => x.d.id === w.definitionId && x.periodeBeginn === w.periodeBeginn);
    return p && w.wert !== null ? [{ id: w.id, schluessel: p.d.schluessel, periodeBeginn: w.periodeBeginn, periodeEnde: w.periodeEnde, wert: w.wert, einheit: p.d.einheit }] : [];
  });
  if (bedingung.art === "runway") {
    const [f] = await tx.select({ warnung: fonds.runwayWarnungMonate }).from(beteiligung).innerJoin(fonds, eq(fonds.id, beteiligung.fondsId)).where(eq(beteiligung.id, ziel.beteiligungId));
    const warnungMonate = f?.warnung ?? 12;
    // Runway aus dieser Abfrage nur, wenn sie die Monatswerte verlangt (Runway-Abfrage); sonst aus den bestätigten Werten.
    const ausAbfrage = anfrage?.positionen.some((p) => p.monat > 0) ? berechnePortfolioRunway(ausAnfrage) : null;
    const runway = ausAbfrage ?? berechnePortfolioRunway(await bestaetigteWerte(tx, ziel.beteiligungId, [KONTOSTAND, MITTELABFLUSS], ziel.periodeEnde));
    if (!runway || Number(runway.months) >= warnungMonate) return null;
    return { art: "runway", wert: runway.months, warnungMonate, ausAbfrage: ausAbfrage !== null, stichtag: runway.asOfDate };
  }
  const schwellen = await wirksameSchwellen(tx, ziel.beteiligungId, bedingung.schluessel);
  const regel = schwellen?.regel;
  if (!schwellen || !regel || regel.critical === null) return null;
  const neuester = <T extends { periodeEnde: string; periodeBeginn: string }>(liste: T[]) => liste.sort((a, b) => b.periodeEnde.localeCompare(a.periodeEnde) || a.periodeBeginn.localeCompare(b.periodeBeginn))[0];
  const eigener = neuester(ausAnfrage.filter((w) => w.schluessel === bedingung.schluessel));
  const wert = eigener ?? neuester(await bestaetigteWerte(tx, ziel.beteiligungId, [bedingung.schluessel], ziel.periodeEnde));
  if (!wert) return null;
  const { definition } = schwellen;
  if (schwellenStatus(regel, wert.wert, kpiPeriodenart(wert.periodeBeginn, wert.periodeEnde), definition.periodizitaet) !== "critical") return null;
  return {
    art: "metric", schluessel: bedingung.schluessel, bezeichnungDe: definition.bezeichnungDe, bezeichnungEn: definition.bezeichnungEn, einheit: definition.einheit, typ: definition.typ,
    wert: wert.wert, critical: regel.critical, direction: regel.direction, ausAbfrage: eigener !== undefined, stichtag: wert.periodeEnde,
  };
}

/**
 * Pflicht je Position einer Abfrage: Pflichtkennzahlen des Katalogs, die Monatswerte und der Kontostand einer Runway-Abfrage und Kennzahlen mit erfüllter Pflichtbedingung
 * (`kennzahl_definition.pflicht_bedingung`, `pruefePflichtBedingung`). Eine Bedingung, die sich nicht prüfen lässt (Angaben fehlen, keine kritische Schwelle), macht nichts zur
 * Pflicht. Im ESG-Fragebogen ist nichts Pflicht.
 */
export async function pflichtRegel(
  tx: Tx,
  a: Pick<KennzahlAbfrage, "beteiligungId" | "art" | "periodeEnde">,
  positionen: readonly Position[],
  werte: readonly AbfrageWert[],
) {
  const runwayAbfrage = positionen.some((p) => p.monat > 0);
  const gruende = new Map<string, PflichtGrund | null>();
  if (a.art !== "esg") {
    for (const p of positionen) {
      if (!p.d.pflichtBedingung || p.d.pflicht || gruende.has(p.d.id)) continue;
      gruende.set(p.d.id, await pruefePflichtBedingung(tx, a, p.d.pflichtBedingung, { positionen, werte }));
    }
  }
  /** Grund einer bedingten Pflicht (Abfrageseite, Formular des Unternehmens, interner Prüfdialog); `null`, wenn die Position ohne Bedingung ist oder sie nicht erfüllt. */
  const bedingt = (p: Position) => gruende.get(p.d.id) ?? null;
  const pflicht = (p: Position) => a.art !== "esg" && (p.d.pflicht || p.monat > 0 || (p.d.schluessel === KONTOSTAND && runwayAbfrage) || bedingt(p) !== null);
  return { pflicht, bedingt, runwayAbfrage };
}

/**
 * Text des Grundes für das Formular des Unternehmens (öffentliche Abfrageseite und Beteiligungsportal). Nach außen gehen weder Wert noch Schwelle: Schwellen sind Einstellungen des
 * Fonds, und ein bestätigter Wert kann aus der Fondsverwaltung stammen oder korrigiert sein. Die auslösende Kennzahl wird nur genannt, wenn das Unternehmen sie in dieser Abfrage
 * selbst angegeben hat. Den ausführlichen Grund mit Wert und Schwelle sieht nur der interne Prüfdialog (`bedingt`).
 */
export function pflichtGrundText(g: PflichtGrund, sprache: "de" | "en"): string {
  if (g.art === "runway") {
    return sprache === "de"
      ? `Pflichtangabe wegen der finanziellen Reichweite ${g.ausAbfrage ? "nach Ihren Angaben" : "nach den zuletzt bestätigten Angaben"}.`
      : `Required because of the cash runway ${g.ausAbfrage ? "based on your figures" : "based on the most recently confirmed figures"}.`;
  }
  if (g.ausAbfrage) {
    const name = sprache === "de" ? g.bezeichnungDe : g.bezeichnungEn;
    return sprache === "de" ? `Pflichtangabe wegen Ihrer Angabe zu ${name}.` : `Required because of your figure for ${name}.`;
  }
  return sprache === "de" ? "Pflichtangabe wegen der zuletzt bestätigten Angaben." : "Required because of the most recently confirmed figures.";
}
