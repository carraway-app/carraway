/**
 * Freitexte der Demo-Daten (alle erfunden) in Deutsch und britischem Englisch. Freitexte sind Eingaben der Menschen und werden nicht übersetzt;
 * die Oberfläche zeigt sie, wie sie gespeichert sind. Damit eine englischsprachige Vorführung nicht mit deutschen Notizen durchsetzt ist, wählt der
 * Seed die Sprache der Notizen (`DEMO_SPRACHE=en`, Standard Deutsch). Die Stammdaten (Namen, Orte, Registerangaben nach deutschem Recht) bleiben gleich.
 */

import { INSTRUMENT_BEZEICHNUNG } from "../instrument";

export type DemoSprache = "de" | "en";

type InstrumentArt = keyof typeof INSTRUMENT_BEZEICHNUNG;

export interface DemoTexte {
  bewertung: { insolvenz: string; anschaffungskosten: string; keineNeubewertung: string; letzteRunde: string; multiplikator: string; ertragswert: string; verkauft: string };
  abruf: string;
  /** Bemerkung der Beispiel-Übertragung von Stammanteilen an einen Co-Investor. */
  uebertragung: string;
  ausschuettung: string;
  abstimmung: string;
  absagegruende: readonly string[];
  aktivitaeten: { gespraech: readonly string[]; termin: readonly string[]; notiz: readonly string[]; mail: readonly string[] };
  offenlegung: string;
  reserve: string;
  szenarien: { basis: string; vorsichtig: string };
  /** Registerereignisse und Gegenstand der Demo-Einträge (die Registerangaben selbst wie Gericht, Funktion und Nummer bleiben nach deutschem Recht). */
  register: { gegenstand: string; geschaeftsfuehrung: string; insolvenz: string; kapitalerhoehung: string };
  /** Kommentar zu einer Warnung im Demo-Meldelauf. */
  meldelauf: { kommentar: string };
  /** Bezeichnungen der Instrumente, Runden, Anteilsklassen und Tranchen samt Bedingungen. */
  portfolio: {
    instrument: Record<InstrumentArt, string>;
    /** Eigenkapitalrunden in ihrer Folge (Seed, Serie A, B, C); danach `runde(n)`. */
    runden: readonly string[];
    runde: (nummer: number) => string;
    /** Kurzname der Runde für die Anteilsklasse; danach `runde(n)`. */
    klassenKurz: readonly string[];
    vorzugsanteile: (kurz: string) => string;
    anteile: (runde: string) => string;
    optionsscheineZur: (instrument: string) => string;
    erstauszahlung: string;
    tranche: (nummer: number) => string;
    /** Bedingungen späterer Tranchen (Darlehen); die Länge bestimmt die Auswahl und bleibt in beiden Sprachen gleich. */
    bedingungen: readonly string[];
    bedingung: { vertrag: string; termSheet: string; umsatzziel: string; produktfreigabe: string };
    pool: { beschluss: string; leaverRegel: string };
  };
  /** Bemerkungen der Vorgänge (Zahlungen, Zinsen, Storno, Exit, Wandlung). */
  vorgang: {
    beteiligungsvertrag: string;
    trancheFalsch: string;
    storno: string;
    trancheKorrigiert: string;
    jahreszins: string;
    zinszahlungJahreszins: string;
    zinsenBis: (text: string, ende: string) => string;
    zinszahlungBis: (datum: string) => string;
    zinsenVentureDebt: string;
    zinsenStille: string;
    zusage: { safe: string; wandeldarlehen: string; ventureDebt: string; serieB: string; folgerunde: string };
    auszahlungSafe: string;
    tilgungsrate: string;
    teiltilgung: string;
    rueckzahlungExit: string;
    zinsenUndAufschlag: string;
    verkauf: (datum: string) => string;
    wandlung: {
      zinsen: (wandeln: boolean) => string;
      tilgung: string;
      spitzenbetrag: string;
      zusage: (angaben: string) => string;
      einlage: (angaben: string) => string;
      /** Anzahl Anteile, Nominal und Agio, schon formatiert. */
      angaben: (anteile: string, nominal: string, agio: string) => string;
    };
    /** Zahlenformat der Bemerkungen (Wandlung, Beschlussvorschlag). */
    zahlformat: string;
  };
  /** Deals: Art der Finanzierung im Titel (Länge in beiden Sprachen gleich), Gremium, Auflagen, Beschlussvorschlag. */
  deal: {
    finanzierungen: readonly string[];
    gremium: string;
    auflageBericht: string;
    auflagePlanung: string;
    beschlussvorschlag: (betrag: string) => string;
  };
  /** Quellenangabe der Nachhaltigkeitskennzahlen. */
  quelle: { schaetzung: string; jahresabschluss: string; nachhaltigkeit: string };
  /** Beispiel-Bewertungsrichtlinie (Prüfpunkte der Runde und Kriterien des Bogens). */
  richtlinie: {
    rundenpruefpunkte: string[];
    liquiditaet: { frage: string; hilfe: string };
    umsatz: { frage: string; hilfe: string };
    rueckgang: string;
    keineVeraenderung: string;
  };
}

const DE: DemoTexte = {
  bewertung: {
    insolvenz: "Insolvenzverfahren eröffnet, Wert vollständig berichtigt",
    anschaffungskosten: "Ansatz zu Anschaffungskosten",
    keineNeubewertung: "Keine Neubewertung, Ansatz zu Anschaffungskosten",
    letzteRunde: "Orientierung an der letzten Finanzierungsrunde",
    multiplikator: "Umsatzmultiplikator vergleichbarer Unternehmen",
    ertragswert: "Ertragswert aus der Unternehmensplanung",
    verkauft: "Beteiligung verkauft",
  },
  abruf: "Abruf für Investitionen und Verwaltung",
  uebertragung: "Kauf von Gründeranteilen durch einen Co-Investor",
  ausschuettung: "Ausschüttung aus Exit",
  abstimmung: "Abstimmung mit Co-Investor zu Konditionen",
  absagegruende: [
    "Markt zu klein für die Fondsstrategie",
    "Bewertung nicht darstellbar",
    "Gründerbesetzung unvollständig",
    "Zu früh, Wiedervorlage in zwölf Monaten",
    "Wettbewerber mit besserer Ausgangslage",
    "Konditionen nicht einig geworden",
    "Technologierisiko nach Prüfung zu hoch",
  ],
  aktivitaeten: {
    gespraech: ["Telefonat zum Geschäftsmodell", "Erstes Gespräch mit der Geschäftsführung", "Rückfragen zur Finanzplanung"],
    termin: ["Vorstellungstermin vor Ort", "Termin zu Kennzahlen und Planung", "Gesprächsrunde zur Beteiligungsstruktur"],
    notiz: ["Notiz zur Marktlage", "Eindruck aus dem Gespräch festgehalten", "Offene Punkte der Prüfung"],
    mail: ["Unterlagen angefordert", "Unterlagen erhalten", "Terminabstimmung per Mail"],
  },
  offenlegung: "Neuausrichtung der Anlagestrategie",
  reserve: "Reserve für eine Folgerunde (Beispiel)",
  szenarien: { basis: "Basis", vorsichtig: "Vorsichtig" },
  register: {
    gegenstand: "Entwicklung und Vertrieb von Produkten und Dienstleistungen (erfundener Beispieltext).",
    geschaeftsfuehrung: "Neue Geschäftsführung eingetragen (erfundener Beispieltext).",
    insolvenz: "Eröffnung des Insolvenzverfahrens über das Vermögen der Gesellschaft (erfundener Beispieltext).",
    kapitalerhoehung: "Erhöhung des Stammkapitals auf 28.000 Euro (erfundener Beispieltext).",
  },
  meldelauf: { kommentar: "Angabe wird nach Rückfrage bei der Beteiligung nachgetragen (Beispieltext)." },
  portfolio: {
    instrument: INSTRUMENT_BEZEICHNUNG,
    runden: ["Seed-Runde", "Serie-A-Runde", "Serie-B-Runde", "Serie-C-Runde"],
    runde: (n) => `Runde ${n}`,
    klassenKurz: ["Seed", "Serie A", "Serie B", "Serie C"],
    vorzugsanteile: (kurz) => `${kurz}-Vorzugsanteile`,
    anteile: (runde) => `${runde}-Anteile`,
    optionsscheineZur: (instrument) => `Optionsscheine zur ${instrument}`,
    erstauszahlung: "Erstauszahlung",
    tranche: (n) => `Tranche ${n}`,
    bedingungen: ["Unterzeichneter Vertrag", "Erreichen des Umsatzziels", "Freigabe durch den Beirat", "Nachweis der Produktzulassung", "Unterzeichnetes Term Sheet der nächsten Runde"],
    bedingung: { vertrag: "Unterzeichnung des Vertrags", termSheet: "Unterzeichnetes Term Sheet der Serie A", umsatzziel: "Umsatzziel erreicht", produktfreigabe: "Meilenstein Produktfreigabe" },
    pool: { beschluss: "Gesellschafterbeschluss zur Schaffung des Pools", leaverRegel: "Good Leaver behält gevestete Optionen" },
  },
  vorgang: {
    beteiligungsvertrag: "Beteiligungsvertrag",
    trancheFalsch: "Tranche (Betrag falsch erfasst)",
    storno: "Storno wegen Erfassungsfehler",
    trancheKorrigiert: "Tranche (korrigiert)",
    jahreszins: "Jahreszins 6 %",
    zinszahlungJahreszins: "Zinszahlung zum Jahreszins 6 %",
    zinsenBis: (text, ende) => `${text} bis ${ende}`,
    zinszahlungBis: (datum) => `Zinszahlung zu den Zinsen bis ${datum}`,
    zinsenVentureDebt: "Zinsen Venture Debt",
    zinsenStille: "Zinsen stille Beteiligung",
    zusage: { safe: "Zusage SAFE", wandeldarlehen: "Zusage Wandeldarlehen", ventureDebt: "Zusage Venture Debt", serieB: "Zusage Serie B", folgerunde: "Zusage Folgerunde" },
    auszahlungSafe: "Auszahlung SAFE",
    tilgungsrate: "Tilgungsrate Venture Debt",
    teiltilgung: "Teiltilgung",
    rueckzahlungExit: "Rückzahlung beim Exit",
    zinsenUndAufschlag: "Zinsen und Aufschlag bei Rückzahlung",
    verkauf: (datum) => `Verkauf zum ${datum} (Anteil 1): Barzufluss`,
    wandlung: {
      zinsen: (wandeln) => `Wandlung: Zinsen bis zum Cut-off${wandeln ? " (werden gewandelt)" : " (werden ausgezahlt)"}`,
      tilgung: "Wandlung: Tilgung durch Wandlung in Anteile",
      spitzenbetrag: "Wandlung: Spitzenbetrag ausgezahlt",
      zusage: (angaben) => `Wandlung: Zusage aus Wandlung ${angaben}`,
      einlage: (angaben) => `Wandlung: Einlage aus Wandlung ${angaben}`,
      angaben: (anteile, nominal, agio) => `(${anteile} Anteile, Nominal ${nominal} €, Agio ${agio} €)`,
    },
    zahlformat: "de-DE",
  },
  deal: {
    finanzierungen: ["Seed-Runde", "Wachstumsfinanzierung", "Brückenfinanzierung", "Serie-A-Runde"],
    gremium: "Investitionsausschuss",
    auflageBericht: "Berichtspflicht quartalsweise",
    auflagePlanung: "Nachreichen der Finanzplanung",
    beschlussvorschlag: (betrag) => `Zustimmung zu einer Beteiligung von bis zu ${betrag} Euro, vorbehaltlich der offenen Auflagen.`,
  },
  quelle: { schaetzung: "Schätzung nach Branchenwerten", jahresabschluss: "Jahresabschluss des Unternehmens", nachhaltigkeit: "Nachhaltigkeitsangaben des Unternehmens" },
  richtlinie: {
    rundenpruefpunkte: ["Sind Ausgabepreis und Konditionen belegt?", "Beteiligen sich unabhängige Investoren?"],
    liquiditaet: { frage: "Wie hat sich die Liquiditätslage verändert?", hilfe: "Bestätigten Kontostand zum Stichtag prüfen." },
    umsatz: { frage: "Wie hat sich der Umsatz entwickelt?", hilfe: "Umsatz der Berichtsperiode mit dem bisherigen Verlauf vergleichen." },
    rueckgang: "Wesentlicher Rückgang",
    keineVeraenderung: "Keine wesentliche Veränderung",
  },
};

const EN: DemoTexte = {
  bewertung: {
    insolvenz: "Insolvency proceedings opened, value written off in full",
    anschaffungskosten: "Carried at cost",
    keineNeubewertung: "No revaluation, carried at cost",
    letzteRunde: "Based on the latest financing round",
    multiplikator: "Revenue multiple of comparable companies",
    ertragswert: "Income value from the company's business plan",
    verkauft: "Holding sold",
  },
  abruf: "Capital call for investments and administration",
  uebertragung: "Purchase of founder shares by a co-investor",
  ausschuettung: "Distribution from exit",
  abstimmung: "Alignment with co-investor on terms",
  absagegruende: [
    "Market too small for the fund strategy",
    "Valuation cannot be justified",
    "Founder line-up incomplete",
    "Too early, follow up in twelve months",
    "Competitor with a better starting position",
    "No agreement on terms",
    "Technology risk too high after review",
  ],
  aktivitaeten: {
    gespraech: ["Call on the business model", "First meeting with the management", "Follow-up questions on the financial plan"],
    termin: ["Introduction meeting on site", "Meeting on key figures and planning", "Discussion of the investment structure"],
    notiz: ["Note on the market situation", "Impression from the conversation", "Open points of the review"],
    mail: ["Documents requested", "Documents received", "Scheduling by email"],
  },
  offenlegung: "Realignment of the investment strategy",
  reserve: "Reserve for a follow-on round (example)",
  szenarien: { basis: "Base", vorsichtig: "Cautious" },
  register: {
    gegenstand: "Development and sale of products and services (invented sample text).",
    geschaeftsfuehrung: "New management entered in the register (invented sample text).",
    insolvenz: "Insolvency proceedings opened over the assets of the company (invented sample text).",
    kapitalerhoehung: "Share capital increased to EUR 28,000 (invented sample text).",
  },
  meldelauf: { kommentar: "Item to be supplied after checking with the portfolio company (sample text)." },
  portfolio: {
    instrument: {
      offene_beteiligung: "Equity",
      stille_beteiligung: "Silent partnership",
      darlehen: "Loan",
      wandeldarlehen: "Convertible loan",
      venture_debt: "Venture debt",
      gesellschafterdarlehen: "Shareholder loan",
      safe: "SAFE",
      optionsschein: "Warrants",
    },
    runden: ["Seed round", "Series A round", "Series B round", "Series C round"],
    runde: (n) => `Round ${n}`,
    klassenKurz: ["Seed", "Series A", "Series B", "Series C"],
    vorzugsanteile: (kurz) => `${kurz} preferred shares`,
    anteile: (runde) => `${runde} shares`,
    optionsscheineZur: (instrument) => `Warrants for ${instrument}`,
    erstauszahlung: "Initial disbursement",
    tranche: (n) => `Tranche ${n}`,
    bedingungen: ["Signed agreement", "Revenue target reached", "Approval by the advisory board", "Proof of product approval", "Signed term sheet for the next round"],
    bedingung: { vertrag: "Signing of the agreement", termSheet: "Signed term sheet for the Series A", umsatzziel: "Revenue target reached", produktfreigabe: "Product release milestone" },
    pool: { beschluss: "Shareholder resolution creating the pool", leaverRegel: "Good leaver keeps vested options" },
  },
  vorgang: {
    beteiligungsvertrag: "Investment agreement",
    trancheFalsch: "Tranche (amount recorded incorrectly)",
    storno: "Reversal due to a recording error",
    trancheKorrigiert: "Tranche (corrected)",
    jahreszins: "Annual interest 6%",
    zinszahlungJahreszins: "Interest payment on annual interest 6%",
    zinsenBis: (text, ende) => `${text} to ${ende}`,
    zinszahlungBis: (datum) => `Interest payment for interest to ${datum}`,
    zinsenVentureDebt: "Interest on venture debt",
    zinsenStille: "Interest on silent partnership",
    zusage: { safe: "Commitment SAFE", wandeldarlehen: "Commitment convertible loan", ventureDebt: "Commitment venture debt", serieB: "Commitment Series B", folgerunde: "Commitment follow-on round" },
    auszahlungSafe: "Disbursement SAFE",
    tilgungsrate: "Venture debt repayment instalment",
    teiltilgung: "Partial repayment",
    rueckzahlungExit: "Repayment at exit",
    zinsenUndAufschlag: "Interest and premium on repayment",
    verkauf: (datum) => `Sale on ${datum} (share 1): cash inflow`,
    wandlung: {
      zinsen: (wandeln) => `Conversion: interest to the cut-off${wandeln ? " (converted)" : " (paid out)"}`,
      tilgung: "Conversion: repayment by conversion into shares",
      spitzenbetrag: "Conversion: residual amount paid out",
      zusage: (angaben) => `Conversion: commitment from conversion ${angaben}`,
      einlage: (angaben) => `Conversion: contribution from conversion ${angaben}`,
      angaben: (anteile, nominal, agio) => `(${anteile} shares, nominal EUR ${nominal}, premium EUR ${agio})`,
    },
    zahlformat: "en-GB",
  },
  deal: {
    finanzierungen: ["Seed round", "Growth financing", "Bridge financing", "Series A round"],
    gremium: "Investment committee",
    auflageBericht: "Quarterly reporting",
    auflagePlanung: "Financial plan to be submitted",
    beschlussvorschlag: (betrag) => `Approval of an investment of up to EUR ${betrag}, subject to the open conditions.`,
  },
  quelle: { schaetzung: "Estimate based on sector benchmarks", jahresabschluss: "Annual financial statements of the company", nachhaltigkeit: "Sustainability information of the company" },
  richtlinie: {
    rundenpruefpunkte: ["Are the issue price and terms documented?", "Are independent investors taking part?"],
    liquiditaet: { frage: "How has the liquidity position changed?", hilfe: "Check the confirmed cash balance at the reporting date." },
    umsatz: { frage: "How has revenue developed?", hilfe: "Compare revenue for the reporting period with the previous trend." },
    rueckgang: "Significant decline",
    keineVeraenderung: "No significant change",
  },
};

export const demoTexte = (sprache: DemoSprache = "de"): DemoTexte => (sprache === "en" ? EN : DE);

/** Liest `DEMO_SPRACHE` (`de` oder `en`); alles andere ist ein Fehler, damit sich kein Tippfehler als Deutsch tarnt. */
export function demoSpracheAus(wert: string | undefined): DemoSprache {
  if (wert === undefined || wert === "") return "de";
  if (wert === "de" || wert === "en") return wert;
  throw new Error(`DEMO_SPRACHE "${wert}" ungültig (de oder en).`);
}
