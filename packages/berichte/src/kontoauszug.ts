import ExcelJS from "exceljs";
import { formatBetrag, formatDatum, formatProzent, formatZeitpunkt } from "./format";
import { TEXTE, uebersetzeSchritt } from "./texte";
import type { Sprache } from "./typen";
import { literal, setzePdf, type TypstWert } from "./typst";
import { MIT_GRUNDLAGE } from "./vorlagen";

/**
 * Kapitalkontoauszug je Investor und Stichtag (Issue #613), als PDF (einzeln oder gesammelt, eine Seite je Investor) und als Excel.
 * Beide Ausgaben lesen dasselbe Datenobjekt `KontoauszugDaten`, das die API aus denselben Kapitalkonten baut wie
 * `GET /funds/:id/capital-accounts`. Gezeigt werden nur gebuchte (freigegebene) Bewegungen.
 *
 * Die Beträge stehen als typisierte Zeilen (`art`, `betrag`), nicht als feste Spalten. Ein späteres Kontenschema
 * (z. B. getrennte Kapitalkonten) ergänzt Zeilen mit eigener `gruppe`, ohne die Ausgaben umzubauen.
 */

export type KontoauszugZeilenart =
  | "zusage" | "abgerufen" | "eingezahlt" | "offen" | "offeneZusage" | "ausgeschuettet" | "verwaltungsverguetung" | "fondskosten" | "navAnteil"
  | "kapitalrueckzahlung" | "gewinn" | "ertraege" | "ohneAufschluesselung" | "wiederabrufbar" | "ausgleichKapital" | "ausgleichKosten" | "ausgleichszins";

export interface KontoauszugZeile {
  art: KontoauszugZeilenart | (string & {});
  /** Gruppe der Zeile: `uebersicht`, `ausschuettung` (Aufteilung der Ausschüttungen, Issue #614) oder `ausgleich` (Issue #615). */
  gruppe: string;
  /** Betrag als Dezimalzahl mit Punkt; `null`, wenn er zum Stichtag nicht bestimmbar ist (z. B. NAV-Anteil ohne Bewertung). */
  betrag: string | null;
}

export interface KontoauszugSchritt { zeichen: string; bezeichnung: string; wert: string }

export interface Kontoauszug {
  organisationId: string;
  investor: string;
  /** Anteil am Fonds (0,35 = 35 %). */
  anteil: string;
  zeilen: KontoauszugZeile[];
  /** Fortschreibung des Kontos vom eingezahlten Kapital bis zum NAV-Anteil. */
  rechenweg: KontoauszugSchritt[];
}

export interface KontoauszugDaten {
  fonds: { name: string; kurzname: string; waehrung: string; anschrift: string | null };
  stichtag: string;
  erstelltAm: string;
  konten: Kontoauszug[];
}

const TEXT = {
  de: {
    titel: "Kapitalkontoauszug",
    kopf: "Kapitalkonto",
    stichtag: "Stichtag",
    investor: "Investor",
    fonds: "Fonds",
    anteil: "Anteil am Fonds",
    stand: "Stand zum Stichtag",
    rechenweg: "Fortschreibung des Kontos",
    angaben: "Angabe",
    wert: "Wert",
    zeilen: {
      zusage: "Zusage", abgerufen: "Abgerufen", eingezahlt: "Eingezahlt", offen: "Abgerufen, noch nicht eingezahlt", offeneZusage: "Offene Zusage",
      ausgeschuettet: "Ausgeschüttet", verwaltungsverguetung: "Verwaltungsvergütung (Anteil)", fondskosten: "Fondskosten (Anteil)", navAnteil: "NAV-Anteil",
      kapitalrueckzahlung: "Ausgeschüttet: Kapitalrückzahlung", gewinn: "Ausgeschüttet: Gewinn", ertraege: "Ausgeschüttet: Erträge", ohneAufschluesselung: "Ausgeschüttet: ohne Aufschlüsselung",
      wiederabrufbar: "Davon wieder abrufbar (in der offenen Zusage enthalten)",
      ausgleichKapital: "Ausgleich weiterer Closings: Kapital (im Abgerufenen enthalten)", ausgleichKosten: "Ausgleich weiterer Closings: umverteilte Kosten (in den Kosten enthalten)",
      ausgleichszins: "Ausgleichszins (positiv gezahlt, negativ erhalten)",
    } as Record<string, string>,
    nichtBestimmbar: "nicht bestimmbar",
    hinweis: "Enthalten sind nur freigegebene Buchungen bis zum Stichtag. Beträge sind nach Zusage auf alle Investoren verteilt und auf den Cent gerundet. Gebühren und Kosten mindern das Kapitalkonto, sie werden nicht gesondert eingezahlt.",
    maschinell: "Dieser Auszug wurde maschinell erstellt.",
    blatt: "Kapitalkonten",
    blattRechenweg: "Fortschreibung",
    spalten: { investor: "Investor", anteil: "Anteil", schritt: "Schritt", zeichen: "Zeichen" },
  },
  en: {
    titel: "Capital account statement",
    kopf: "Capital account",
    stichtag: "As of",
    investor: "Investor",
    fonds: "Fund",
    anteil: "Share of the fund",
    stand: "Position as of the date",
    rechenweg: "Roll-forward of the account",
    angaben: "Item",
    wert: "Value",
    zeilen: {
      zusage: "Commitment", abgerufen: "Called", eingezahlt: "Paid in", offen: "Called, not yet paid", offeneZusage: "Unfunded commitment",
      ausgeschuettet: "Distributed", verwaltungsverguetung: "Management fee (share)", fondskosten: "Fund expenses (share)", navAnteil: "NAV share",
      kapitalrueckzahlung: "Distributed: capital return", gewinn: "Distributed: gain", ertraege: "Distributed: income", ohneAufschluesselung: "Distributed: not broken down",
      wiederabrufbar: "Of which recallable (included in the unfunded commitment)",
      ausgleichKapital: "Equalization for later closings: capital (included in called)", ausgleichKosten: "Equalization for later closings: reallocated expenses (included in expenses)",
      ausgleichszins: "Equalization interest (positive paid, negative received)",
    } as Record<string, string>,
    nichtBestimmbar: "not available",
    hinweis: "Only approved bookings up to the as-of date are included. Amounts are allocated pro rata to commitments across all investors and rounded to the cent. Fees and expenses reduce the capital account; they are not paid in separately.",
    maschinell: "This statement was generated automatically.",
    blatt: "Capital accounts",
    blattRechenweg: "Roll-forward",
    spalten: { investor: "Investor", anteil: "Share", schritt: "Step", zeichen: "Sign" },
  },
} as const;

const SCHRIFT = {
  de: { wasserzeichen: TEXTE.de.wasserzeichen, freigegeben: TEXTE.de.freigegeben, seite: TEXTE.de.seite, von: TEXTE.de.von, wissensstand: TEXTE.de.wissensstand },
  en: { wasserzeichen: TEXTE.en.wasserzeichen, freigegeben: TEXTE.en.freigegeben, seite: TEXTE.en.seite, von: TEXTE.en.von, wissensstand: TEXTE.en.wissensstand },
} as const;

/** Bezeichnung einer Zeile; unbekannte Arten (späteres Kontenschema) erscheinen mit ihrem Schlüssel. */
export function kontoauszugZeilenText(art: string, sprache: Sprache): string {
  return TEXT[sprache].zeilen[art] ?? art;
}

const SEITE = String.raw`
#for (i, k) in data.konten.enumerate() [
  #if i > 0 { pagebreak() }
  #beschriftung(data.m.kopf)
  #v(0.5 * u)
  #text(font: anzeige, weight: 700, size: 24pt, tracking: -0.02em)[#data.m.titel]
  #v(0.5 * u)
  #text(size: 11pt, fill: grau)[#data.fonds · #k.investor]
  #v(1 * u)
  #kacheln(2,
    (label: data.m.investor, wert: k.investor),
    (label: data.m.stichtag, wert: data.stichtagText),
    (label: data.m.navAnteil, wert: k.navAnteil, dunkel: true),
    (label: data.m.anteil, wert: k.anteil),
  )
  #grid(columns: (1fr, 1fr), column-gutter: u,
    [#abschnitt(data.m.stand)
     #tabelle2((data.m.angaben, data.m.wert), k.zeilen, ("left", "right"), (3, 2))],
    [#abschnitt(data.m.rechenweg)
     #tabelle2((data.m.angaben, data.m.wert), k.rechenweg, ("left", "right"), (3, 2))],
  )
  #v(0.5 * u)
  #text(size: 8pt, fill: grau)[#data.m.hinweis]
  #v(1 * u)
  #text(size: 8pt, fill: grau)[#data.m.maschinell]
]
`;

/** Typst-Quelltext (getrennt vom Setzen, damit Tests den Text ohne Compiler prüfen können). */
export function kontoauszugQuelle(d: KontoauszugDaten, sprache: Sprache): string {
  const m = TEXT[sprache];
  const betrag = (w: string | null) => (w === null ? m.nichtBestimmbar : formatBetrag(w, sprache, d.fonds.waehrung));
  const daten: Record<string, TypstWert> = {
    sprache,
    entwurf: false,
    titel: m.titel,
    kopf: `${m.kopf} · ${d.fonds.kurzname}`,
    stichtag: formatDatum(d.stichtag, sprache),
    stichtagText: formatDatum(d.stichtag, sprache),
    wissensstand: formatZeitpunkt(d.erstelltAm, sprache),
    t: { ...SCHRIFT[sprache], stichtag: m.stichtag },
    m: {
      kopf: m.kopf, titel: m.titel, investor: m.investor, stichtag: m.stichtag, anteil: m.anteil, stand: m.stand, rechenweg: m.rechenweg,
      angaben: m.angaben, wert: m.wert, hinweis: m.hinweis, maschinell: m.maschinell, navAnteil: m.zeilen.navAnteil!,
    },
    briefkopf: { name: d.fonds.name, zeilen: (d.fonds.anschrift ?? "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean) },
    fonds: d.fonds.name,
    konten: d.konten.map((k) => ({
      investor: k.investor,
      anteil: formatProzent(k.anteil, sprache),
      navAnteil: betrag(k.zeilen.find((z) => z.art === "navAnteil")?.betrag ?? null),
      zeilen: k.zeilen.map((z) => [kontoauszugZeilenText(z.art, sprache), betrag(z.betrag)]),
      rechenweg: k.rechenweg.map((s) => [`${s.zeichen ? `${s.zeichen} ` : ""}${uebersetzeSchritt(s.bezeichnung, sprache)}`, s.wert === "—" ? "—" : betrag(s.wert)]),
    })),
  };
  return `#let data = ${literal(daten)}\n${MIT_GRUNDLAGE(SEITE)}`;
}

export function erzeugeKontoauszug(d: KontoauszugDaten, sprache: Sprache): Uint8Array {
  return setzePdf(kontoauszugQuelle(d, sprache));
}

/**
 * Excel mit denselben Zahlen: Blatt 1 eine Zeile je Investor und eine Spalte je Zeilenart (in der Reihenfolge des ersten Kontos),
 * Blatt 2 die Fortschreibung je Investor. Beträge als Zahlen mit Format, Kopfzeile eingefroren.
 */
export async function erzeugeKontoauszugExcel(d: KontoauszugDaten, sprache: Sprache): Promise<Uint8Array> {
  const m = TEXT[sprache];
  const wb = new ExcelJS.Workbook();
  wb.creator = "Carraway";
  wb.created = new Date(`${d.erstelltAm}`);
  const format = `#,##0.00 "${d.fonds.waehrung}"`;
  const arten: string[] = [];
  for (const k of d.konten) for (const z of k.zeilen) if (!arten.includes(z.art)) arten.push(z.art);
  const blatt = wb.addWorksheet(m.blatt);
  blatt.columns = [
    { header: m.spalten.investor, key: "investor", width: 36 },
    { header: m.spalten.anteil, key: "anteil", width: 10, style: { numFmt: "0.00%" } },
    ...arten.map((art) => ({ header: kontoauszugZeilenText(art, sprache), key: art, width: 18, style: { numFmt: format } })),
  ];
  for (const k of d.konten) {
    const werte: Record<string, string | number | null> = { investor: k.investor, anteil: Number(k.anteil) };
    for (const z of k.zeilen) werte[z.art] = z.betrag === null ? null : Number(z.betrag);
    blatt.addRow(werte);
  }
  const kopf = (b: ExcelJS.Worksheet) => {
    b.getRow(1).font = { bold: true };
    b.views = [{ state: "frozen", ySplit: 1 }];
  };
  kopf(blatt);
  const schritte = wb.addWorksheet(m.blattRechenweg);
  schritte.columns = [
    { header: m.spalten.investor, key: "investor", width: 36 },
    { header: m.spalten.zeichen, key: "zeichen", width: 8 },
    { header: m.spalten.schritt, key: "schritt", width: 44 },
    { header: m.wert, key: "wert", width: 18, style: { numFmt: format } },
  ];
  for (const k of d.konten) {
    for (const s of k.rechenweg) schritte.addRow({ investor: k.investor, zeichen: s.zeichen, schritt: uebersetzeSchritt(s.bezeichnung, sprache), wert: s.wert === "—" ? null : Number(s.wert) });
  }
  kopf(schritte);
  const info = blatt.getCell(d.konten.length + 3, 1);
  info.value = `${d.fonds.name} · ${m.stichtag} ${formatDatum(d.stichtag, sprache)} · ${m.hinweis}`;
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
