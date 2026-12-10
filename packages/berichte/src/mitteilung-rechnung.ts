/**
 * Rechenweg einer Mitteilung an einen Investor (Issue #612), ohne Datenbank. Die Positionen sind eine Aufschlüsselung des Abrufs oder der
 * Ausschüttung nach Verwendung. Jede Position wird im Verhältnis zum Fondsbetrag auf den Anteil des Investors umgelegt, auf den Cent
 * gerundet nach dem größten Rest; die Positionen des Investors ergeben genau seinen gebuchten Anteil.
 *
 * Die Verrechnung ist eine Darstellung in der Mitteilung, keine Buchung: offene Beträge früherer Abrufe und ein Gegenbetrag (bei einem
 * Abruf eine Ausschüttung desselben Fonds) werden gezeigt und mit dem Betrag verrechnet. Der Zahlungseingang wird weiter gebucht.
 */

export type Positionsart = "anlage" | "verwaltungsverguetung" | "fondskosten" | "sonstiges";
export type Position = { art: Positionsart | string; betrag: string };

export interface RechnungsEingabe {
  art: "abruf" | "ausschuettung";
  /** Anteil des Investors an der Bewegung (gebucht). */
  betrag: string;
  /** Betrag der ganzen Bewegung. */
  fondsBetrag: string;
  /** Aufschlüsselung der ganzen Bewegung; leer oder fehlend: eine Position mit dem ganzen Betrag. */
  positionen?: Position[] | null;
  /** Offene Beträge des Investors aus früheren Abrufen zum Datum der Mitteilung (nur gebuchte, freigegebene Buchungen). */
  offen?: string | null;
  /** Bei einem Abruf: Anteil des Investors an einer verrechneten Ausschüttung. */
  gegenbetrag?: { valuta: string; betrag: string } | null;
}

export interface Rechnung {
  positionen: Position[];
  /** Summe der Positionen, gleich dem Anteil des Investors. */
  summe: string;
  offen: string;
  gegenbetrag: { valuta: string; betrag: string } | null;
  /** Ergebnis der Verrechnung. Nie negativ; `richtung` sagt, wer zahlt. */
  ergebnis: string;
  /** `investor`: der Investor überweist; `fonds`: der Fonds zahlt aus; `keine`: nichts zu zahlen. */
  richtung: "investor" | "fonds" | "keine";
}

/** Betrag als ganze Cent (`"-12.3"` → -1230n). Mehr als zwei Nachkommastellen werden kaufmännisch gerundet. */
export function cent(betrag: string): bigint {
  const negativ = betrag.trim().startsWith("-");
  const [ganz = "0", bruch = ""] = betrag.trim().replace(/^[-+]/, "").split(".");
  let wert = BigInt(ganz || "0") * 100n + BigInt((bruch + "00").slice(0, 2));
  if (Number(bruch[2] ?? "0") >= 5) wert += 1n;
  return negativ ? -wert : wert;
}

export const alsBetrag = (c: bigint) => {
  const n = c < 0n ? -c : c;
  return `${c < 0n ? "-" : ""}${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
};

/** Verteilt `betrag` nach den Gewichten (Beträge) auf den Cent: größter Rest, bei Gleichstand die frühere Position. */
export function verteileNachRest(betrag: string, gewichte: string[]): string[] {
  const ziel = cent(betrag);
  const g = gewichte.map(cent);
  const summe = g.reduce((a, b) => a + b, 0n);
  if (summe === 0n) return g.map((_, i) => alsBetrag(i === 0 ? ziel : 0n));
  const vorzeichen = ziel < 0n ? -1n : 1n;
  const betragAbs = ziel * vorzeichen;
  const basis = g.map((x) => (betragAbs * x) / summe);
  const reste = g.map((x, i) => ({ i, rest: (betragAbs * x) % summe }));
  let offen = betragAbs - basis.reduce((a, b) => a + b, 0n);
  reste.sort((a, b) => (b.rest > a.rest ? 1 : b.rest < a.rest ? -1 : a.i - b.i));
  for (const { i } of reste) {
    if (offen <= 0n) break;
    basis[i] = basis[i]! + 1n;
    offen -= 1n;
  }
  return basis.map((b) => alsBetrag(b * vorzeichen));
}

export function berechneMitteilung(e: RechnungsEingabe): Rechnung {
  const positionen = e.positionen?.length ? e.positionen : [{ art: e.art === "abruf" ? "anlage" : "sonstiges", betrag: e.fondsBetrag }];
  if (positionen.reduce((s, p) => s + cent(p.betrag), 0n) !== cent(e.fondsBetrag)) throw new Error("Die Positionen ergeben nicht den Betrag der Bewegung.");
  const anteile = verteileNachRest(e.betrag, positionen.map((p) => p.betrag));
  const summe = cent(e.betrag);
  const offen = cent(e.offen ?? "0");
  const gegen = e.art === "abruf" && e.gegenbetrag ? cent(e.gegenbetrag.betrag) : 0n;
  // Abruf: Anteil + offene Beträge − Ausschüttung = Zahlung des Investors. Ausschüttung: Anteil − offene Beträge = Auszahlung des Fonds.
  const saldo = e.art === "abruf" ? summe + offen - gegen : summe - offen;
  const richtung = saldo === 0n ? "keine" : (saldo > 0n) === (e.art === "abruf") ? "investor" : "fonds";
  return {
    positionen: positionen.map((p, i) => ({ art: p.art, betrag: anteile[i]! })),
    summe: alsBetrag(summe),
    offen: alsBetrag(offen),
    gegenbetrag: e.art === "abruf" && e.gegenbetrag ? { valuta: e.gegenbetrag.valuta, betrag: alsBetrag(gegen) } : null,
    ergebnis: alsBetrag(saldo < 0n ? -saldo : saldo),
    richtung,
  };
}
