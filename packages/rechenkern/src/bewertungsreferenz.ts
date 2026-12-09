import { Decimal } from "./decimal.js";
import { konvertiere, type Umrechnungsfaktor } from "./waehrung.js";

export function rundenreferenz(bestaende: readonly string[], preisJeAnteil: string | null, faktor: Pick<Umrechnungsfaktor, "zaehler" | "nenner"> | null = { zaehler: new Decimal(1), nenner: new Decimal(1) }) {
  const anteile = bestaende.length ? bestaende.reduce((summe, anzahl) => summe.plus(anzahl), new Decimal(0)).toFixed(0) : null;
  const wert = anteile !== null && preisJeAnteil !== null && faktor
    ? konvertiere(new Decimal(anteile).times(preisJeAnteil), faktor).toDecimalPlaces(2) : null;
  return { anteile, preisJeAnteil, vorgeschlagen: wert?.lt("10000000000000000") ? wert.toFixed(2) : null };
}

export function niedrigererAnteilspreis(preis: string | null, vergleich: string | null) {
  return preis !== null && vergleich !== null ? new Decimal(preis).lt(vergleich) : null;
}
