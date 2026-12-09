import { zerlege } from "./datum.js";
import { Decimal } from "./decimal.js";

export function aelterAlsMonate(von: string, stichtag: string, monate: number) {
  const { jahr, monat, tag } = zerlege(von);
  const ende = new Date(Date.UTC(jahr, monat + monate, 0)).getUTCDate();
  const grenze = new Date(Date.UTC(jahr, monat - 1 + monate, Math.min(tag, ende))).toISOString().slice(0, 10);
  return stichtag > grenze;
}

export function bewertungsHinweise(e: {
  seit: string; stichtag: string; fairValue: string | null; nav: string | null;
  begruendungMonate: number; grossMonate: number; grossProzent: number;
}) {
  const prozent = e.fairValue !== null && e.nav !== null && new Decimal(e.nav).gt(0)
    ? new Decimal(e.fairValue).times(100).div(e.nav) : null;
  return {
    begruendungNoetig: aelterAlsMonate(e.seit, e.stichtag, e.begruendungMonate),
    grossePosition: prozent !== null && prozent.gt(e.grossProzent) && aelterAlsMonate(e.seit, e.stichtag, e.grossMonate),
    navAnteil: prozent?.toFixed(2) ?? null,
  };
}

/** Bei einem anteiligen Verkauf geht derselbe Anteil der noch wirksamen Abschreibung ab. */
export function anteiligerBerichtigungsabgang(berichtigung: Decimal.Value, anteil: Decimal.Value) {
  return Decimal.max(0, berichtigung).times(anteil).toDecimalPlaces(2);
}

export function werthaltigkeit(e: {
  fairValue: string | null; buchwert: Decimal.Value; abschreibungen: Decimal.Value;
  nebenkosten: Decimal.Value; abschlag: boolean; downRound: boolean;
}) {
  const buchwert = new Decimal(e.buchwert).plus(e.nebenkosten);
  const anschaffungskosten = buchwert.plus(Decimal.max(0, e.abschreibungen));
  const basis = { buchwert: buchwert.toFixed(2), anschaffungskosten: anschaffungskosten.toFixed(2) };
  if (e.fairValue === null) return { ...basis, grund: "fair_value_missing" as const, betrag: null };
  const fairValue = new Decimal(e.fairValue);
  if (fairValue.lt(buchwert)) {
    if (!e.abschlag && !e.downRound) return { ...basis, grund: "no_discount_or_down_round" as const, betrag: null };
    return { ...basis, grund: "impairment_proposed" as const, betrag: buchwert.minus(fairValue).toFixed(2) };
  }
  if (fairValue.gt(buchwert) && anschaffungskosten.gt(buchwert)) {
    return { ...basis, grund: "reversal_proposed" as const, betrag: buchwert.minus(Decimal.min(fairValue, anschaffungskosten)).toFixed(2) };
  }
  return { ...basis, grund: "no_adjustment" as const, betrag: null };
}

export function bewertungsRueckvergleich(vorher: string | null, neu: string | null, anteil = "1") {
  const vergleichswert = vorher === null ? null : new Decimal(vorher).times(anteil).toDecimalPlaces(2);
  return {
    vergleichswert: vergleichswert?.toFixed(2) ?? null,
    differenz: vergleichswert !== null && neu !== null ? new Decimal(neu).minus(vergleichswert).toFixed(2) : null,
  };
}
