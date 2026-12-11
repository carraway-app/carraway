import { formatBetrag, formatDatum, formatProzent, formatZeitpunkt } from "./format";
import type { Bankverbindung } from "./mitteilung";
import { TEXTE } from "./texte";
import type { Sprache } from "./typen";
import { literal, setzePdf, type TypstWert } from "./typst";
import { MIT_GRUNDLAGE } from "./vorlagen";

/**
 * Mitteilung an einen Investor zum Ausgleich bei einem weiteren Closing (Issue #615, eine Seite, PDF, Deutsch oder Englisch).
 * Gezeigt werden der Ausgleich auf das Kapital, der Ausgleichszins und die Zahlung, die ohne Zahlung umverteilten Kosten und je
 * ausgeglichenem Abruf oder Kostenposten die Differenz mit Zinsformel. Positive Beträge zahlt der Investor, negative erhält er.
 */

export interface AusgleichsMitteilungsPosten {
  art: "abruf" | "kosten";
  valuta: string;
  /** Betrag des Postens im Fonds. */
  betrag: string;
  /** Differenz des Investors (positiv: Nachzahlung). */
  differenz: string;
  zins: string;
  zinsFormel: string | null;
}

export interface AusgleichsMitteilungsDaten {
  fonds: { name: string; kurzname: string; waehrung: string };
  investor: string;
  /** Valuta des Ausgleichs als `JJJJ-MM-TT`. */
  valuta: string;
  /** Wirksamkeitsdatum des Closings. */
  wirksamAm: string;
  /** Zusage des Investors nach dem Closing und sein Anteil am Fonds (0,35 = 35 %). */
  zusage: string;
  anteil: string;
  kapital: string;
  kosten: string;
  zins: string;
  /** Kapital und Zins: positiv zahlt der Investor, negativ erhält er. */
  zahlung: string;
  /** Zinssatz, Methode und Zeitraum; `null` ohne Zins. */
  zinsAngaben: { satz: string; methode: string; ab: string | null; bis: string } | null;
  posten: AusgleichsMitteilungsPosten[];
  referenz: string;
  /** Bankverbindung des Fonds; nur für Zahlende gezeigt. */
  bank: Bankverbindung | null;
  anschrift: string | null;
  erstelltAm: string;
}

const TEXT = {
  de: {
    titel: "Mitteilung zum Ausgleich",
    kopf: "Ausgleich weiteres Closing",
    fonds: "Fonds",
    investor: "Investor",
    valuta: "Valuta",
    angaben: "Angaben",
    wert: "Wert",
    rechenweg: "Rechenweg",
    kapital: "Ausgleich auf das abgerufene Kapital",
    zins: "Ausgleichszins",
    zahlung: "Zahlung",
    kosten: "Umverteilte Kosten (ohne Zahlung, mindern das Kapitalkonto)",
    ergebnis: { investor: "Von Ihnen zu überweisen", fonds: "An Sie auszuzahlen", keine: "Kein Betrag zu zahlen" },
    posten: "Ausgeglichene Posten",
    postenArt: { abruf: "Abruf", kosten: "Kosten" },
    spalten: { posten: "Posten", fonds: "Fonds", differenz: "Ihre Differenz", zins: "Zins", formel: "Zinsformel" },
    closing: "Wirksamkeit des Closings",
    zusage: "Ihre Zusage nach dem Closing",
    anteil: "Ihr Anteil am Fonds",
    zinssatz: "Zinssatz",
    zeitraum: "Zinszeitraum",
    ohneZins: "ohne Zins",
    abPosten: "Valuta des Postens",
    verwendungszweck: "Verwendungszweck",
    bankverbindung: "Bankverbindung",
    kontoinhaber: "Kontoinhaber",
    bank: "Bank",
    iban: "IBAN",
    bic: "BIC",
    hinweis: "Mit dem Closing tragen alle Investoren die Abrufe und Kosten vor dem Wirksamkeitsdatum nach ihrer neuen Zusage. Neue Investoren zahlen ihren Anteil nach, bisherige erhalten den zu viel getragenen Teil zurück; ihr abgerufenes Kapital mindert sich entsprechend (nicht wieder abrufbar). Positive Beträge zahlt der Investor, negative erhält er.",
    hinweisZahlung: "Der Betrag ist zur Valuta auf die angegebene Bankverbindung zu überweisen.",
    hinweisAuszahlung: "Der Betrag wird zur Valuta an die hinterlegte Bankverbindung des Investors überwiesen.",
    maschinell: "Diese Mitteilung wurde maschinell erstellt.",
  },
  en: {
    titel: "Equalization notice",
    kopf: "Equalization later closing",
    fonds: "Fund",
    investor: "Investor",
    valuta: "Value date",
    angaben: "Details",
    wert: "Value",
    rechenweg: "Calculation",
    kapital: "Equalization of called capital",
    zins: "Equalization interest",
    zahlung: "Payment",
    kosten: "Reallocated expenses (no payment, reduce the capital account)",
    ergebnis: { investor: "Amount for you to transfer", fonds: "Amount paid out to you", keine: "No amount to pay" },
    posten: "Equalized items",
    postenArt: { abruf: "Capital call", kosten: "Expenses" },
    spalten: { posten: "Item", fonds: "Fund", differenz: "Your difference", zins: "Interest", formel: "Interest formula" },
    closing: "Closing effective date",
    zusage: "Your commitment after the closing",
    anteil: "Your share of the fund",
    zinssatz: "Interest rate",
    zeitraum: "Interest period",
    ohneZins: "no interest",
    abPosten: "value date of the item",
    verwendungszweck: "Payment reference",
    bankverbindung: "Bank details",
    kontoinhaber: "Account holder",
    bank: "Bank",
    iban: "IBAN",
    bic: "BIC",
    hinweis: "With the closing, all investors bear the capital calls and expenses before the effective date according to their new commitment. New investors pay their share, existing investors receive back the part they bore in excess; their called capital is reduced accordingly (not recallable). Positive amounts are paid by the investor, negative amounts are received.",
    hinweisZahlung: "The amount is to be transferred to the stated bank account on the value date.",
    hinweisAuszahlung: "The amount is transferred to the investor's bank account on file on the value date.",
    maschinell: "This notice was generated automatically.",
  },
} as const;

const SCHRIFT = {
  de: { wasserzeichen: TEXTE.de.wasserzeichen, freigegeben: TEXTE.de.freigegeben, seite: TEXTE.de.seite, von: TEXTE.de.von, wissensstand: TEXTE.de.wissensstand },
  en: { wasserzeichen: TEXTE.en.wasserzeichen, freigegeben: TEXTE.en.freigegeben, seite: TEXTE.en.seite, von: TEXTE.en.von, wissensstand: TEXTE.en.wissensstand },
} as const;

const SEITE = String.raw`
#beschriftung(data.m.kopf)
#v(0.5 * u)
#text(font: anzeige, weight: 700, size: 24pt, tracking: -0.02em)[#data.m.titel]
#v(0.5 * u)
#text(size: 11pt, fill: grau)[#data.untertitel]
#v(1 * u)
#kacheln(2,
  (label: data.m.fonds, wert: data.fonds),
  (label: data.m.investor, wert: data.investor),
  (label: data.m.ergebnis, wert: data.betrag, dunkel: true),
  (label: data.m.valuta, wert: data.valuta),
)
#grid(columns: (1fr, 1fr), column-gutter: u,
  [#abschnitt(data.m.rechenweg)
   #tabelle2((data.m.angaben, data.m.wert), data.rechenweg, ("left", "right"), (3, 2))],
  [#abschnitt(data.m.angaben)
   #tabelle2((data.m.angaben, data.m.wert), data.angaben, ("left", "right"), (3, 2))],
)
#if data.posten.len() > 0 [
  #abschnitt(data.m.posten)
  #tabelle2(data.m.spalten, data.posten, ("left", "right", "right", "right", "left"), (3, 2, 2, 2, 3))
]
#grid(columns: (1fr, 1fr), column-gutter: u,
  if data.bank.len() > 0 [#abschnitt(data.m.bankverbindung)
   #tabelle2((data.m.angaben, data.m.wert), data.bank, ("left", "right"), (1, 2))] else [],
  [#v(1 * u)
   #text(size: 8pt, fill: grau)[#data.hinweis]
   #v(0.5 * u)
   #text(size: 8pt, fill: grau)[#data.m.maschinell]],
)
`;

/** Typst-Quelltext der Mitteilung (getrennt vom Setzen, damit Tests den Text ohne Compiler prüfen können). */
export function ausgleichMitteilungQuelle(d: AusgleichsMitteilungsDaten, sprache: Sprache, optionen: { entwurf?: boolean } = {}): string {
  const m = TEXT[sprache];
  const betrag = (w: string) => formatBetrag(w, sprache, d.fonds.waehrung);
  const zahlung = Number(d.zahlung);
  const richtung = zahlung > 0 ? "investor" : zahlung < 0 ? "fonds" : "keine";
  const ohneVorzeichen = d.zahlung.replace(/^-/, "");
  const z = d.zinsAngaben;
  const daten: Record<string, TypstWert> = {
    sprache,
    entwurf: optionen.entwurf ?? false,
    titel: m.titel,
    kopf: `${m.kopf} · ${d.fonds.kurzname}`,
    stichtag: formatDatum(d.valuta, sprache),
    wissensstand: formatZeitpunkt(d.erstelltAm, sprache),
    t: { ...SCHRIFT[sprache], stichtag: m.valuta },
    m: {
      kopf: m.kopf, titel: m.titel, fonds: m.fonds, investor: m.investor, valuta: m.valuta, angaben: m.angaben, wert: m.wert,
      rechenweg: m.rechenweg, posten: m.posten, bankverbindung: m.bankverbindung, maschinell: m.maschinell, ergebnis: m.ergebnis[richtung],
      spalten: [m.spalten.posten, m.spalten.fonds, m.spalten.differenz, m.spalten.zins, m.spalten.formel],
    },
    briefkopf: { name: d.fonds.name, zeilen: (d.anschrift ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean) },
    untertitel: `${d.fonds.name} · ${d.investor}`,
    fonds: d.fonds.name,
    investor: d.investor,
    betrag: betrag(ohneVorzeichen),
    valuta: formatDatum(d.valuta, sprache),
    rechenweg: [
      [m.kapital, betrag(d.kapital)],
      [`+ ${m.zins}`, betrag(d.zins)],
      [`= ${m.zahlung}`, betrag(d.zahlung)],
      ...(d.kosten !== "0.00" ? [[m.kosten, betrag(d.kosten)]] : []),
    ],
    angaben: [
      [m.closing, formatDatum(d.wirksamAm, sprache)],
      [m.zusage, betrag(d.zusage)],
      [m.anteil, formatProzent(d.anteil, sprache)],
      [m.zinssatz, z ? `${formatProzent(z.satz, sprache)} · ${z.methode}` : m.ohneZins],
      ...(z ? [[m.zeitraum, `${z.ab ? formatDatum(z.ab, sprache) : m.abPosten} – ${formatDatum(z.bis, sprache)}`]] : []),
      [m.verwendungszweck, d.referenz],
    ],
    posten: d.posten.map((p) => [`${m.postenArt[p.art]} ${formatDatum(p.valuta, sprache)}`, betrag(p.betrag), betrag(p.differenz), betrag(p.zins), p.zinsFormel ?? "–"]),
    bank: d.bank && zahlung > 0 ? [
      [m.kontoinhaber, d.bank.kontoinhaber],
      ...(d.bank.bank ? [[m.bank, d.bank.bank]] : []),
      [m.iban, d.bank.iban.replace(/(.{4})/g, "$1 ").trim()],
      ...(d.bank.bic ? [[m.bic, d.bank.bic]] : []),
    ] : [],
    hinweis: `${m.hinweis} ${zahlung > 0 ? m.hinweisZahlung : zahlung < 0 ? m.hinweisAuszahlung : ""}`.trim(),
  };
  return `#let data = ${literal(daten)}\n${MIT_GRUNDLAGE(SEITE)}`;
}

/** `entwurf`: Vorschau vor der Freigabe, mit Wasserzeichen. */
export function erzeugeAusgleichMitteilung(d: AusgleichsMitteilungsDaten, sprache: Sprache, optionen: { entwurf?: boolean } = {}): Uint8Array {
  return setzePdf(ausgleichMitteilungQuelle(d, sprache, optionen));
}
