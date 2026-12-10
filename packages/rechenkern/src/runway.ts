import { Decimal } from "./decimal.js";
import { kpiZeitraumAus } from "./kpi.js";

interface RunwayWert {
  id: string;
  schluessel: string;
  periodeBeginn: string;
  periodeEnde: string;
  wert: string;
  einheit: string;
}

/** Drei abgeschlossene, aufeinanderfolgende Monatswerte bis zum Kontostand. Positive Werte sind Mittelabflüsse. */
export function berechnePortfolioRunway(werte: readonly RunwayWert[]) {
  const saldo = werte.filter((w) => w.schluessel === "liquiditaet" && kpiZeitraumAus(w.periodeEnde.slice(0, 7))?.ende === w.periodeEnde)
    .sort((a, b) => b.periodeEnde.localeCompare(a.periodeEnde) || b.periodeBeginn.localeCompare(a.periodeBeginn))[0];
  if (!saldo?.einheit || !/^-?\d+(\.\d+)?$/.test(saldo.wert) || new Decimal(saldo.wert).isNegative()) return null;

  const datum = new Date(`${saldo.periodeEnde}T00:00:00Z`);
  const brennwerte: RunwayWert[] = [];
  for (let i = 0; i < 3; i++) {
    const monat = new Date(Date.UTC(datum.getUTCFullYear(), datum.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    const periode = kpiZeitraumAus(monat);
    const wert = periode && werte.find((w) => w.schluessel === "mittelabfluss_monat" && w.periodeBeginn === periode.beginn && w.periodeEnde === periode.ende);
    if (!wert || wert.einheit !== saldo.einheit || !/^-?\d+(\.\d+)?$/.test(wert.wert)) return null;
    brennwerte.push(wert);
  }
  const betraege = brennwerte.map((w) => new Decimal(w.wert));
  const durchschnitt = Decimal.sum(...betraege).div(3);
  if (durchschnitt.lte(0)) return null;
  const months = new Decimal(saldo.wert).div(durchschnitt).toFixed(2);
  return {
    months, asOfDate: saldo.periodeEnde, unit: saldo.einheit,
    calculation: `${saldo.wert} ÷ ((${brennwerte.map((w) => w.wert).join(" + ")}) ÷ 3) = ${months}`,
    sourceIds: [saldo.id, ...brennwerte.map((w) => w.id)],
  };
}

/** Monatsende drei Monate vor einem Monatsende (`2026-09-30` → `2026-06-30`). */
function monatsendeVorDrei(datum: string) {
  const d = new Date(`${datum}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 0)).toISOString().slice(0, 10);
}

/**
 * Runway heute und im Vorquartal: Der Vergleichswert verwendet nur Werte bis drei Monate vor dem Kontostand des aktuellen Runways.
 * Fehlt einer der beiden, bleibt er `null`.
 */
export function berechnePortfolioRunwayMitVorquartal(werte: readonly RunwayWert[]) {
  const aktuell = berechnePortfolioRunway(werte);
  if (!aktuell) return { aktuell: null, vorquartal: null };
  const grenze = monatsendeVorDrei(aktuell.asOfDate);
  return { aktuell, vorquartal: berechnePortfolioRunway(werte.filter((w) => w.periodeEnde <= grenze)) };
}
