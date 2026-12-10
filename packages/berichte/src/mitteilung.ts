import { formatBetrag, formatDatum, formatProzent, formatZeitpunkt } from "./format";
import type { Rechnung } from "./mitteilung-rechnung";
import { TEXTE } from "./texte";
import type { Sprache } from "./typen";
import { literal, setzePdf, type TypstWert } from "./typst";
import { MIT_GRUNDLAGE } from "./vorlagen";

/**
 * Mitteilung an einen Investor zu einem Kapitalabruf oder einer Ausschüttung (eine Seite, PDF, Deutsch oder Englisch).
 * Die Beträge sind die auf den Cent verteilten Anteile des Investors (größter Rest wie im LP-Bericht); dazu der Stand der Zusage,
 * der Abrufe und der Ausschüttungen bis einschließlich dieser Bewegung. Seit Issue #612 mit Briefkopf und Bankverbindung des Fonds,
 * Aufschlüsselung nach Positionen und Rechenweg der Verrechnung (`berechneMitteilung`), Zahlungsfrist und Verwendungszweck.
 */

export interface Bankverbindung { kontoinhaber: string; bank: string | null; iban: string; bic: string | null }

export interface MitteilungsDaten {
  fonds: { name: string; kurzname: string; waehrung: string };
  investor: string;
  art: "abruf" | "ausschuettung";
  /** Fälligkeit (Abruf) oder Valuta (Ausschüttung) als `JJJJ-MM-TT`. */
  valuta: string;
  /** Anteil des Investors an der Bewegung. */
  betrag: string;
  /** Betrag der ganzen Bewegung im Fonds. */
  fondsBetrag: string;
  /** Anteil des Investors am Fonds (0,35 = 35 %). */
  anteil: string;
  /** Verwendungszweck, vom System vorgeschlagen. */
  referenz: string;
  /** Bankverbindung des Fonds; bei einem Abruf Pflicht (die API lehnt sonst ab). */
  bank: Bankverbindung | null;
  /** Briefkopf: Anschrift des Fonds, eine Zeile je Zeile; leer zeigt nur den Namen. */
  anschrift: string | null;
  /** Rechenweg mit Positionen und Verrechnung. */
  rechnung: Rechnung;
  /** Zeitpunkt der Freigabe (ISO). */
  erstelltAm: string;
  /** Stand bis einschließlich dieser Bewegung. */
  summen: { zusage: string; abgerufen: string; ausgeschuettet: string; offeneZusage: string };
  /** Wieder abrufbarer Teil des Investoranteils an einer Ausschüttung (Issue #614). */
  wiederabrufbar?: string | null;
}

const TEXT = {
  de: {
    titel: { abruf: "Mitteilung zum Kapitalabruf", ausschuettung: "Mitteilung zur Ausschüttung" },
    kopf: { abruf: "Kapitalabruf", ausschuettung: "Ausschüttung" },
    fonds: "Fonds",
    investor: "Investor",
    frist: { abruf: "Fällig am", ausschuettung: "Valuta" },
    valutaKurz: { abruf: "Fälligkeit", ausschuettung: "Valuta" },
    angaben: "Angaben",
    wert: "Wert",
    fondsBetrag: { abruf: "Abrufbetrag des Fonds", ausschuettung: "Ausschüttungsbetrag des Fonds" },
    anteilAmFonds: "Ihr Anteil am Fonds",
    verwendungszweck: "Verwendungszweck",
    bankverbindung: "Bankverbindung",
    kontoinhaber: "Kontoinhaber",
    bank: "Bank",
    iban: "IBAN",
    bic: "BIC",
    rechenweg: "Rechenweg",
    position: { anlage: "Anlage", verwaltungsverguetung: "Verwaltungsvergütung", fondskosten: "Fondskosten", sonstiges: "Sonstiges", kapitalrueckzahlung: "Kapitalrückzahlung", gewinn: "Gewinn", ertraege: "Erträge" } as Record<string, string>,
    wiederabrufbar: "Davon wieder abrufbar (erhöht die offene Zusage)",
    summe: { abruf: "Ihr Anteil am Abruf", ausschuettung: "Ihr Anteil an der Ausschüttung" },
    offenFrueher: { abruf: "Zuzüglich offene Beträge früherer Abrufe", ausschuettung: "Abzüglich offene Beträge früherer Abrufe" },
    gegen: (datum: string) => `Abzüglich verrechnete Ausschüttung vom ${datum}`,
    ergebnis: { investor: "Von Ihnen zu überweisen", fonds: "An Sie auszuzahlen", keine: "Nach Verrechnung kein Betrag offen" },
    zahlungsfrist: "Zahlungsfrist",
    hinweisVerrechnung: "Die Verrechnung betrifft nur diese Mitteilung. Abruf, Ausschüttung und Zahlungseingänge bleiben einzeln gebucht.",
    stand: "Stand nach dieser Mitteilung",
    zusage: "Zusage",
    abgerufen: "Abrufe bis dahin",
    ausgeschuettet: "Ausschüttungen bis dahin",
    offeneZusage: "Offene Zusage",
    hinweisAbruf: "Der Betrag ist bis zum genannten Datum auf die angegebene Bankverbindung zu überweisen.",
    hinweisAusschuettung: "Der Betrag wird zum genannten Datum an die hinterlegte Bankverbindung des Investors überwiesen.",
    hinweisVerteilung: "Die Beträge sind nach der Zusage anteilig auf alle Investoren des Fonds verteilt und auf den Cent gerundet; die Summe aller Anteile ergibt den Betrag des Fonds.",
    maschinell: "Diese Mitteilung wurde maschinell erstellt.",
  },
  en: {
    titel: { abruf: "Capital call notice", ausschuettung: "Distribution notice" },
    kopf: { abruf: "Capital call", ausschuettung: "Distribution" },
    fonds: "Fund",
    investor: "Investor",
    frist: { abruf: "Due on", ausschuettung: "Value date" },
    valutaKurz: { abruf: "Due date", ausschuettung: "Value date" },
    angaben: "Details",
    wert: "Value",
    fondsBetrag: { abruf: "Call amount of the fund", ausschuettung: "Distribution amount of the fund" },
    anteilAmFonds: "Your share of the fund",
    verwendungszweck: "Payment reference",
    bankverbindung: "Bank details",
    kontoinhaber: "Account holder",
    bank: "Bank",
    iban: "IBAN",
    bic: "BIC",
    rechenweg: "Calculation",
    position: { anlage: "Investments", verwaltungsverguetung: "Management fee", fondskosten: "Fund expenses", sonstiges: "Other", kapitalrueckzahlung: "Capital return", gewinn: "Gain", ertraege: "Income" } as Record<string, string>,
    wiederabrufbar: "Of which recallable (increases the unfunded commitment)",
    summe: { abruf: "Your share of the call", ausschuettung: "Your share of the distribution" },
    offenFrueher: { abruf: "Plus outstanding amounts from earlier calls", ausschuettung: "Less outstanding amounts from earlier calls" },
    gegen: (datum: string) => `Less distribution of ${datum} set off`,
    ergebnis: { investor: "Amount for you to transfer", fonds: "Amount paid out to you", keine: "No amount outstanding after set-off" },
    zahlungsfrist: "Payment deadline",
    hinweisVerrechnung: "The set-off applies to this notice only. Call, distribution and receipts remain booked individually.",
    stand: "Position after this notice",
    zusage: "Commitment",
    abgerufen: "Called to date",
    ausgeschuettet: "Distributed to date",
    offeneZusage: "Unfunded commitment",
    hinweisAbruf: "The amount is to be transferred to the stated bank account by the date shown.",
    hinweisAusschuettung: "The amount is transferred to the investor's bank account on file on the date shown.",
    hinweisVerteilung: "Amounts are allocated pro rata to commitments across all investors of the fund and rounded to the cent; the shares of all investors add up to the amount of the fund.",
    maschinell: "This notice was generated automatically.",
  },
} as const;

const SCHRIFT = {
  de: { wasserzeichen: TEXTE.de.wasserzeichen, freigegeben: TEXTE.de.freigegeben, seite: TEXTE.de.seite, von: TEXTE.de.von, wissensstand: TEXTE.de.wissensstand },
  en: { wasserzeichen: TEXTE.en.wasserzeichen, freigegeben: TEXTE.en.freigegeben, seite: TEXTE.en.seite, von: TEXTE.en.von, wissensstand: TEXTE.en.wissensstand },
} as const;

const SEITE = String.raw`
#beschriftung(data.m.kopfZeile)
#v(0.5 * u)
#text(font: anzeige, weight: 700, size: 24pt, tracking: -0.02em)[#data.titel]
#v(0.5 * u)
#text(size: 11pt, fill: grau)[#data.untertitel]
#v(1 * u)
#grid(columns: (1fr, 1fr), column-gutter: u, row-gutter: u,
  kachel(data.m.fonds, data.fonds),
  kachel(data.m.investor, data.investor),
  kachel(data.m.anteilBetrag, data.betrag, dunkel: true),
  kachel(data.m.frist, data.valuta),
)
#grid(columns: (3fr, 2fr), column-gutter: u,
  [#abschnitt(data.m.rechenweg)
   #tabelle2((data.m.angaben, data.m.wert), data.rechenweg, ("left", "right"), (2, 1))],
  [#abschnitt(data.m.stand)
   #tabelle2((data.m.angaben, data.m.wert), data.stand, ("left", "right"), (3, 2))],
)
#if data.verrechnet [
  #v(0.5 * u)
  #text(size: 8pt, fill: grau)[#data.m.hinweisVerrechnung]
]
#grid(columns: (1fr, 1fr), column-gutter: u,
  [#abschnitt(data.m.angaben)
   #tabelle2((data.m.angaben, data.m.wert), data.angaben, ("left", "right"), (1, 1))],
  if data.bank.len() > 0 [#abschnitt(data.m.bankverbindung)
   #tabelle2((data.m.angaben, data.m.wert), data.bank, ("left", "right"), (1, 2))] else [],
)
#v(0.5 * u)
#text(size: 8pt, fill: grau)[#data.hinweis]
#v(0.5 * u)
#text(size: 8pt, fill: grau)[#data.m.hinweisVerteilung]
#v(1 * u)
#text(size: 8pt, fill: grau)[#data.m.maschinell]
`;

/** Typst-Quelltext der Mitteilung (getrennt vom Setzen, damit Tests den Text ohne Compiler prüfen können). */
export function mitteilungQuelle(d: MitteilungsDaten, sprache: Sprache, optionen: { entwurf?: boolean } = {}): string {
  const m = TEXT[sprache];
  const betrag = (w: string) => formatBetrag(w, sprache, d.fonds.waehrung);
  const titel = m.titel[d.art];
  const r = d.rechnung;
  const daten: Record<string, TypstWert> = {
    sprache,
    entwurf: optionen.entwurf ?? false,
    titel,
    kopf: `${m.kopf[d.art]} · ${d.fonds.kurzname}`,
    stichtag: formatDatum(d.valuta, sprache),
    wissensstand: formatZeitpunkt(d.erstelltAm, sprache),
    t: { ...SCHRIFT[sprache], stichtag: m.valutaKurz[d.art] },
    m: {
      kopfZeile: m.kopf[d.art],
      fonds: m.fonds,
      investor: m.investor,
      anteilBetrag: m.ergebnis[r.richtung],
      frist: m.frist[d.art],
      angaben: m.angaben,
      wert: m.wert,
      stand: m.stand,
      hinweisVerteilung: m.hinweisVerteilung,
      maschinell: m.maschinell,
      rechenweg: m.rechenweg,
      bankverbindung: m.bankverbindung,
      hinweisVerrechnung: m.hinweisVerrechnung,
    },
    briefkopf: { name: d.fonds.name, zeilen: (d.anschrift ?? "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean) },
    verrechnet: r.offen !== "0.00" || r.gegenbetrag !== null,
    rechenweg: [
      ...(r.positionen.length > 1 ? r.positionen.map((p) => [m.position[p.art] ?? p.art, betrag(p.betrag)]) : []),
      [m.summe[d.art], betrag(r.summe)],
      ...(r.offen !== "0.00" ? [[m.offenFrueher[d.art], betrag(r.offen)]] : []),
      ...(r.gegenbetrag ? [[m.gegen(formatDatum(r.gegenbetrag.valuta, sprache)), betrag(r.gegenbetrag.betrag)]] : []),
      [m.ergebnis[r.richtung], betrag(r.ergebnis)],
    ],
    untertitel: `${d.fonds.name} · ${d.investor}`,
    fonds: d.fonds.name,
    investor: d.investor,
    betrag: betrag(r.ergebnis),
    valuta: formatDatum(d.valuta, sprache),
    angaben: [
      [m.fondsBetrag[d.art], betrag(d.fondsBetrag)],
      [m.anteilAmFonds, formatProzent(d.anteil, sprache)],
      [d.art === "abruf" ? m.zahlungsfrist : m.frist[d.art], formatDatum(d.valuta, sprache)],
      [m.verwendungszweck, d.referenz],
      ...(d.wiederabrufbar && d.wiederabrufbar !== "0.00" ? [[m.wiederabrufbar, betrag(d.wiederabrufbar)]] : []),
    ],
    bank: d.bank ? [
      [m.kontoinhaber, d.bank.kontoinhaber],
      ...(d.bank.bank ? [[m.bank, d.bank.bank]] : []),
      [m.iban, d.bank.iban.replace(/(.{4})/g, "$1 ").trim()],
      ...(d.bank.bic ? [[m.bic, d.bank.bic]] : []),
    ] : [],
    hinweis: d.art === "abruf" ? m.hinweisAbruf : m.hinweisAusschuettung,
    stand: [
      [m.zusage, betrag(d.summen.zusage)],
      [m.abgerufen, betrag(d.summen.abgerufen)],
      [m.ausgeschuettet, betrag(d.summen.ausgeschuettet)],
      [m.offeneZusage, betrag(d.summen.offeneZusage)],
    ],
  };
  return `#let data = ${literal(daten)}\n${MIT_GRUNDLAGE(SEITE)}`;
}

/** `entwurf`: Vorschau vor der Freigabe, mit Wasserzeichen. */
export function erzeugeMitteilung(d: MitteilungsDaten, sprache: Sprache, optionen: { entwurf?: boolean } = {}): Uint8Array {
  return setzePdf(mitteilungQuelle(d, sprache, optionen));
}
