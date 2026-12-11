import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getDocumentProxy } from "unpdf";
import { OPS } from "unpdf/pdfjs";
import { describe, expect, it } from "vitest";
import {
  berechneMitteilung,
  erzeugeAuswertungPdf,
  erzeugeBelegPdf,
  erzeugeExitListePdf,
  erzeugeFondsbericht,
  erzeugeGremienvorlage,
  erzeugeKontoauszug,
  erzeugeLpBericht,
  erzeugeMitteilung,
  erzeugePaiErklaerung,
  erzeugePortfolioListePdf,
  erzeugeQuartalsbericht,
  erzeugeSzenarioberichtPdf,
  TEXTE,
  type ExitListeDaten,
  type FondsberichtDaten,
  type GremienDaten,
  type Kennzahl,
  type KontoauszugDaten,
  type LpBerichtDaten,
  type MitteilungsDaten,
  type PaiErklaerungDaten,
  type PortfolioListeDaten,
  type QuartalsberichtDaten,
  type SzenarioberichtDaten,
} from "../index";

/**
 * Layoutprüfung der PDF-Exporte mit bewusst langen Werten und Bezeichnungen: Kein Text verlässt den Satzspiegel,
 * keine Kachel lässt Text heraus, Kacheln einer Reihe sind gleich hoch und Texte einer Zeile überlagern sich nicht.
 * Gemessen wird im fertigen PDF: Textstücke mit Lage und Breite, Kacheln als gefüllte Flächen in den Kachelfarben.
 * Mit `BERICHTE_PDF_ORDNER` legt der Test die erzeugten PDFs zum Ansehen in diesem Ordner ab.
 */

const RAND_X = 48; // Seitenrand links und rechts (6 × 8 pt)
const RAND_UNTEN = 64; // unterer Seitenrand (8 × 8 pt); darunter steht nur die Fußzeile
const FUSSZEILE_BIS = 45; // Grundlinie der Fußzeile liegt darunter
const KACHEL_INNEN = 4; // Mindestabstand des Textes zum Kachelrand
const TOLERANZ = 0.5;
const KACHELFARBEN = new Set(["#edf3ec", "#163b33"]);

interface Textstueck {
  text: string;
  x: number;
  y: number;
  breite: number;
  groesse: number;
}
interface Flaeche {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Seite {
  nummer: number;
  breite: number;
  texte: Textstueck[];
  kacheln: Flaeche[];
}

type Matrix = [number, number, number, number, number, number];
const mal = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const punkt = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

async function vermesse(pdf: Uint8Array): Promise<Seite[]> {
  const dokument = await getDocumentProxy(new Uint8Array(pdf));
  const seiten: Seite[] = [];
  for (let nummer = 1; nummer <= dokument.numPages; nummer++) {
    const seite = await dokument.getPage(nummer);
    const [, , breite] = seite.view as [number, number, number, number];
    const { items } = await seite.getTextContent();
    const texte: Textstueck[] = [];
    for (const eintrag of items) {
      if (!("str" in eintrag) || eintrag.str.trim() === "") continue;
      const [a, b, , , x, y] = eintrag.transform as number[];
      if (Math.abs(b!) > 0.01) continue; // gedrehtes Wasserzeichen
      texte.push({ text: eintrag.str, x: x!, y: y!, breite: eintrag.width, groesse: Math.abs(a!) });
    }
    // Gefüllte Flächen in den Kachelfarben: Lage aus Transformationsmatrix und Begrenzungsrahmen des Pfads.
    const liste = await seite.getOperatorList();
    const kacheln: Flaeche[] = [];
    let zustand = { m: [1, 0, 0, 1, 0, 0] as Matrix, farbe: "" };
    const stapel: (typeof zustand)[] = [];
    liste.fnArray.forEach((op, i) => {
      const args = liste.argsArray[i] as unknown[];
      if (op === OPS.save) stapel.push({ ...zustand });
      else if (op === OPS.restore) zustand = stapel.pop() ?? zustand;
      else if (op === OPS.transform) zustand = { ...zustand, m: mal(args as Matrix, zustand.m) };
      else if (op === OPS.setFillRGBColor) zustand = { ...zustand, farbe: String(args[0]).toLowerCase() };
      else if (op === OPS.constructPath && KACHELFARBEN.has(zustand.farbe)) {
        const rahmen = args[2] as number[] | null;
        if (!rahmen) return;
        const [ax, ay] = punkt(zustand.m, rahmen[0]!, rahmen[1]!);
        const [bx, by] = punkt(zustand.m, rahmen[2]!, rahmen[3]!);
        kacheln.push({ x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) });
      }
    });
    seiten.push({ nummer, breite, texte, kacheln });
  }
  return seiten;
}

const beschreibe = (s: Textstueck) => `„${s.text}“ (x ${s.x.toFixed(1)}–${(s.x + s.breite).toFixed(1)}, y ${s.y.toFixed(1)})`;

/** Alle Befunde eines PDFs; leer heißt: nichts läuft heraus. */
function befunde(seiten: Seite[], gleicheHoehe: boolean): string[] {
  const aus: string[] = [];
  for (const seite of seiten) {
    const rechts = seite.breite - RAND_X;
    for (const s of seite.texte) {
      if (s.x < RAND_X - TOLERANZ || s.x + s.breite > rechts + TOLERANZ) aus.push(`Seite ${seite.nummer}: außerhalb des Satzspiegels ${beschreibe(s)}`);
      if (s.y > FUSSZEILE_BIS && s.y < RAND_UNTEN - 0.25 * s.groesse) aus.push(`Seite ${seite.nummer}: unter dem Satzspiegel ${beschreibe(s)}`);
      for (const k of seite.kacheln) {
        const inZeile = s.y > k.y0 && s.y < k.y1;
        const ueberdeckt = s.x < k.x1 && s.x + s.breite > k.x0;
        if (inZeile && ueberdeckt && (s.x < k.x0 + KACHEL_INNEN - TOLERANZ || s.x + s.breite > k.x1 - KACHEL_INNEN + TOLERANZ)) {
          aus.push(`Seite ${seite.nummer}: ragt aus der Kachel (x ${k.x0.toFixed(1)}–${k.x1.toFixed(1)}) ${beschreibe(s)}`);
        }
      }
    }
    // Kacheln mit gleicher Oberkante bilden eine Reihe und sind gleich hoch.
    const reihen = new Map<number, Flaeche[]>();
    for (const k of seite.kacheln) {
      const oben = Math.round(k.y1 * 2) / 2;
      reihen.set(oben, [...(reihen.get(oben) ?? []), k]);
    }
    for (const [oben, reihe] of gleicheHoehe ? reihen : []) {
      const hoehen = reihe.map((k) => k.y1 - k.y0);
      if (Math.max(...hoehen) - Math.min(...hoehen) > TOLERANZ) aus.push(`Seite ${seite.nummer}: Kacheln der Reihe bei y ${oben} ungleich hoch (${hoehen.map((h) => h.toFixed(1)).join(", ")})`);
    }
    // Texte überlagern sich nicht (überlaufende Tabellenzellen, Kopfzeile in der Marke): Rahmen je Textstück
    // von knapp unter der Grundlinie bis zur Versalhöhe.
    const rahmen = (s: Textstueck) => ({ x0: s.x, x1: s.x + s.breite, y0: s.y - 0.15 * s.groesse, y1: s.y + 0.7 * s.groesse });
    seite.texte.forEach((a, i) => {
      for (const b of seite.texte.slice(i + 1)) {
        const ra = rahmen(a);
        const rb = rahmen(b);
        const waagrecht = Math.min(ra.x1, rb.x1) - Math.max(ra.x0, rb.x0);
        const senkrecht = Math.min(ra.y1, rb.y1) - Math.max(ra.y0, rb.y0);
        if (waagrecht > 1 && senkrecht > 0.5) aus.push(`Seite ${seite.nummer}: Texte überlagern sich ${beschreibe(a)} und ${beschreibe(b)}`);
      }
    });
  }
  return aus;
}

async function pruefe(name: string, pdf: Uint8Array, { gleicheHoehe = true, mitKacheln = true } = {}): Promise<Seite[]> {
  const ordner = process.env.BERICHTE_PDF_ORDNER;
  if (ordner) {
    mkdirSync(ordner, { recursive: true });
    writeFileSync(join(ordner, `${name}.pdf`), pdf);
  }
  const seiten = await vermesse(pdf);
  if (mitKacheln) expect(seiten.some((s) => s.kacheln.length > 0), `${name}: keine Kachel gefunden (Messung prüft sonst nichts)`).toBe(true);
  expect(befunde(seiten, gleicheHoehe), name).toEqual([]);
  return seiten;
}

// --- Datensatz mit langen Werten und Bezeichnungen ---

const kz = (wert: string | null): Kennzahl => ({ wert, schritte: [{ zeichen: "=", bezeichnung: "Wert zum Stichtag", wert: wert ?? "nicht definiert" }] });
const LANGER_NAME = "Unternehmen mit außergewöhnlich langem Firmennamen Technologie- und Beteiligungsverwaltungsgesellschaft mbH";
const LANGER_FONDS = "Beispielfonds Wachstum und Infrastruktur Nordeuropa II GmbH & Co. KG";

const fonds = (waehrung: string): FondsberichtDaten => ({
  fonds: { name: LANGER_FONDS, kurzname: "BWI II", waehrung, zeichnungskapital: "987654321098.76" },
  stichtag: "2025-12-31",
  wissensstand: "2026-01-15T10:00:00Z",
  kennzahlen: {
    abgerufen: kz("-123456789.12"),
    eingezahlt: kz("100000000000.00"),
    offen: kz("-5000000.00"),
    ueberfaellig: kz("999999999.99"),
    ungeklaert: kz("123456789.00"),
    ausschuettungen: kz("456789012345.67"),
    nav: kz(null),
    tvpi: kz(null),
    dpi: kz("12345.678"),
    rvpi: kz("0.5"),
    irr: kz("-0.9876"),
  },
  beteiligungen: [
    { id: "b1", organisation: { name: LANGER_NAME, sektor: "Software" }, instrument: "offene_beteiligung", status: "aktiv", erstinvestment: "2023-01-01", zusage: "900000000.00", investiert: "876543210.98", rueckfluesse: "-12345678.90", letzteBewertung: { stichtag: "2025-12-31", wert: "998877665544.33", methode: "letzte_runde" }, multiple: kz("1234.5") },
    { id: "b2", organisation: { name: "Beta Beispiel", sektor: null }, instrument: "darlehen", status: "exit", erstinvestment: "2022-05-01", zusage: "500000000.00", investiert: "500000000.00", rueckfluesse: "900000000.00", letzteBewertung: null, multiple: kz("1.8") },
  ],
});

const lp: LpBerichtDaten = {
  ...fonds("CHF"),
  kapitalkonten: [
    { investor: "Versorgungswerk der Beispielberufe mit sehr langem Namen Körperschaft des öffentlichen Rechts", anteil: "0.600000", zusage: "592592592659.26", abgerufen: "-74074073.47", eingezahlt: "60000000000.00", offen: "-3000000.00", ueberfaellig: "599999999.99", ausgeschuettet: "274073407407.40", offeneZusage: "592666666732.73", navAnteil: null, verwaltungsverguetung: "-1234567.89", fondskosten: "98765432.10" },
    { investor: "Muster Stiftung", anteil: "0.400000", zusage: "395061728439.50", abgerufen: "-49382715.65", eingezahlt: "40000000000.00", offen: "-2000000.00", ueberfaellig: "400000000.00", ausgeschuettet: "182715604938.27", offeneZusage: "395111111155.15", navAnteil: null, verwaltungsverguetung: "823045.26", fondskosten: "65843621.40" },
  ],
};

const quartal: QuartalsberichtDaten = {
  stichtag: "2025-12-31",
  wissensstand: "2026-01-15T10:00:00Z",
  fonds: { name: LANGER_FONDS, kurzname: "BWI II" },
  organisation: { name: LANGER_NAME, sektor: "Software", ort: "Berlin" },
  beteiligung: { instrument: "offene_beteiligung", status: "aktiv", erstinvestment: "2023-01-01" },
  vorgaenge: [
    { art: "auszahlung", valuta: "2025-10-01", betrag: "-987654321098.76", bemerkung: "Bemerkung mit einem langen Text zur Einordnung des Vorgangs und weiteren Angaben", istStorno: false, storniert: false },
    { art: "zins", valuta: "2025-11-15", betrag: "123456789.01", bemerkung: null, istStorno: false, storniert: false },
  ],
  bewertungsverlauf: Array.from({ length: 12 }, (_, i) => ({ stichtag: `${2023 + Math.floor(i / 4)}-${["03-31", "06-30", "09-30", "12-31"][i % 4]}`, wert: String(998877665544.33 - i * 12345678901), methode: "letzte_runde" })),
  kennzahlen: { investiert: kz("876543210987.65"), rueckfluesse: kz("-123456789012.34"), bewertung: kz("998877665544.33"), multiple: kz("12345.67"), irr: kz(null) },
  unternehmenskennzahlen: [
    { schluessel: "umsatz", bezeichnungDe: "Umsatzerlöse aus gewöhnlicher Geschäftstätigkeit", bezeichnungEn: "Revenue", einheit: "EUR", typ: "betrag", periodeBeginn: "2025-01-01", periodeEnde: "2025-12-31", ist: "987654321098.76", plan: "-123456789012.34", absolut: "1111111110111.10", prozent: "-900.123" },
  ],
};

const portfolioliste: PortfolioListeDaten = {
  // Langer Kurzname: Die Kopfzeile darf nicht in die Marke laufen.
  fonds: { name: LANGER_FONDS, kurzname: "Beispielfonds-Wachstum-Infrastruktur-Nordeuropa-II-Teilfonds-Erneuerbare-Energien", waehrung: "EUR", zeichnungskapital: "987654321098.76" },
  stichtag: "2025-12-31",
  wissensstand: "2026-01-15T10:00:00Z",
  zeilen: [LANGER_NAME, "Beta Beispiel"].map((organisation, i) => ({
    organisation,
    sektor: "Erneuerbare Energien und Speichertechnologie",
    phase: "Series C Erweiterungsrunde",
    instrument: "offene_beteiligung",
    status: "aktiv",
    betreuung: "Beispielperson mit langem Doppelnamen",
    zusage: "987654321098.76",
    investiert: `-${876543210987 + i}.65`,
    buchwert: "998877665544.33",
    wertberichtigung: "-123456789012.34",
    offeneZusage: "111111111111.11",
    bewertung: "998877665544.33",
    multiple: "1234.56",
  })),
};

const exitliste: ExitListeDaten = {
  fonds: portfolioliste.fonds,
  stichtag: "2025-12-31",
  wissensstand: "2026-01-15T10:00:00Z",
  zeilen: [{ organisation: LANGER_NAME, art: "verkauf", datum: "2025-06-30", investiert: "876543210987.65", erloes: "-998877665544.33", multiple: "1234.56", irr: "-0.9876", offeneForderungen: "123456789012.34" }],
};

const gremien: GremienDaten = {
  stichtag: "2026-01-15",
  wissensstand: "2026-01-15T10:00:00Z",
  deals: [
    {
      titel: `${LANGER_NAME}, Erweiterungsrunde`,
      organisation: { name: LANGER_NAME, sektor: "Erneuerbare Energien und Speichertechnologie", ort: "Berlin" },
      fonds: LANGER_FONDS,
      ticket: "987654321098.76",
      quelle: "Empfehlung",
      betreuung: "Beispielperson",
      beschluesse: [{ gremium: "Investitionsausschuss", datum: "2026-01-10", ergebnis: "zugestimmt", betrag: "987654321098.76", auflagen: null }],
    },
  ],
};

const pai: PaiErklaerungDaten = {
  fonds: { name: LANGER_FONDS, kurzname: "BWI II", waehrung: "EUR", zeichnungskapital: "987654321098.76" },
  jahr: 2025,
  stichtag: "2025-12-31",
  wissensstand: "2026-01-15T10:00:00Z",
  katalogVersion: 12345,
  offenlegung: { art: "art8", gueltigAb: "2024-01-01" },
  unternehmen: 3,
  befunde: [],
  zeilen: [
    { code: "t1_01_scope1", indikator: "t1_01", tabelle: 1, nr: 1, bezeichnungDe: "Treibhausgasemissionen", bezeichnungEn: "GHG emissions", metrikDe: "Scope-1-Treibhausgasemissionen", metrikEn: "Scope 1 greenhouse gas emissions", einheit: "t CO2e", wert: "98765432109.87", abdeckung: "0.788906", schaetzanteil: "0.225694", vorjahr: { wert: "-12345678901.23", abdeckung: "0.5", schaetzanteil: null }, quartale: [] },
  ],
};

const szenario: SzenarioberichtDaten = {
  fonds: { name: LANGER_FONDS, kurzname: "BWI II", waehrung: "EUR" },
  erzeugt: "2026-11-20T10:00:00Z",
  szenarien: [
    {
      name: "Basisszenario mit langer Bezeichnung",
      status: "festgeschrieben",
      basisStichtag: "2026-11-20",
      ergebnisHash: "ab".repeat(32),
      jahre: [2026, 2027].map((jahr, i) => ({ jahr, ist: i === 0, abrufe: "-987654321098.76", ausschuettungenNetto: "998877665544.33", navNetto: "-123456789012.34", dpi: "12345.6789", tvpi: "12345.6789", irrNetto: i === 0 ? null : "-0.9876" })),
      beteiligungen: [{ name: LANGER_NAME, ausstiegsJahr: 2028, erloesBeiAusstieg: "987654321098.76", wahrscheinlichkeit: "0.5", erwarteterErloes: "493827160549.38", erloesQuelle: "wasserfall" }],
      befunde: [],
    },
  ],
  vergleich: {
    kennzahlen: [{ schluessel: "gebuehrenSumme", werte: ["-987654321098.76"] }],
    jkurve: [{ jahr: 2027, werte: [{ tvpi: "12345.6789", irrNetto: "-0.9876" }] }],
  },
};

const kontoauszug: KontoauszugDaten = {
  fonds: { name: LANGER_FONDS, kurzname: "BWI II", waehrung: "EUR", anschrift: "Beispielstraße 1\n20095 Hamburg" },
  stichtag: "2026-06-30",
  erstelltAm: "2026-07-02T10:00:00.000Z",
  konten: [
    {
      organisationId: "o1",
      investor: lp.kapitalkonten[0]!.investor,
      anteil: "0.123456",
      zeilen: [
        { art: "zusage", gruppe: "uebersicht", betrag: "987654321098.76" },
        { art: "abgerufen", gruppe: "uebersicht", betrag: "-123456789012.34" },
        { art: "navAnteil", gruppe: "uebersicht", betrag: "-998877665544.33" },
      ],
      rechenweg: [{ zeichen: "=", bezeichnung: "NAV-Anteil", wert: "-998877665544.33" }],
    },
  ],
};

const mitteilung: MitteilungsDaten = {
  fonds: { name: LANGER_FONDS, kurzname: "BWI II", waehrung: "EUR" },
  investor: lp.kapitalkonten[0]!.investor,
  art: "abruf",
  valuta: "2026-03-31",
  betrag: "592592592659.26",
  fondsBetrag: "987654321098.76",
  anteil: "0.600000",
  referenz: "BWI II / KA / 2026-03-31 / ABCD1234",
  erstelltAm: "2026-03-20T10:00:00Z",
  summen: { zusage: "592592592659.26", abgerufen: "592592592659.26", ausgeschuettet: "0.00", offeneZusage: "0.00" },
  bank: { kontoinhaber: LANGER_FONDS, bank: "Beispielbank", iban: "DE89370400440532013000", bic: "COBADEFFXXX" },
  anschrift: "Musterstraße 1\n20095 Hamburg",
  rechnung: berechneMitteilung({ art: "abruf", betrag: "592592592659.26", fondsBetrag: "987654321098.76" }),
};

describe("PDF-Exporte: Inhalte bleiben in Kacheln und Satzspiegel", () => {
  it("Fondsbericht (Euro, Deutsch; US-Dollar, Englisch)", async () => {
    await pruefe("fondsbericht-de", erzeugeFondsbericht(fonds("EUR"), "de", { entwurf: false }));
    await pruefe("fondsbericht-en", erzeugeFondsbericht(fonds("USD"), "en", { entwurf: false }));
  });

  it("Status statt Zahl („Salden fehlen“, „nicht definiert“) steht kleiner als Zahlen und in einer Zeile", async () => {
    for (const sprache of ["de", "en"] as const) {
      const seiten = await pruefe(`fondsbericht-status-${sprache}`, erzeugeFondsbericht(fonds("EUR"), sprache, { entwurf: false }));
      const texte = seiten[1]!.texte;
      const zahl = texte.find((s) => s.text.includes("12.345,68x") || s.text.includes("12,345.68x"));
      expect(zahl).toBeDefined();
      for (const status of [TEXTE[sprache].navSaldenFehlen, TEXTE[sprache].nichtDefiniert]) {
        const woerter = status.split(" ");
        const stuecke = texte.filter((s) => woerter.some((w) => s.text.split(/\s+/).includes(w)));
        expect(stuecke.length, status).toBeGreaterThan(0);
        expect(new Set(stuecke.map((s) => Math.round(s.y))).size, `${status} in einer Zeile`).toBe(1);
        for (const s of stuecke) expect(s.groesse, status).toBeLessThan(zahl!.groesse);
      }
    }
  });

  it("LP-Bericht (Schweizer Franken, Kosten und Zahlungsstand)", async () => {
    await pruefe("lp-bericht", erzeugeLpBericht(lp, "de", { entwurf: false, freitexte: { vorwort: "Vorwort mit normalem Text." } }));
  });

  it("Quartalsbericht", async () => {
    await pruefe("quartalsbericht", erzeugeQuartalsbericht(quartal, "de", { entwurf: false }));
  });

  it("Portfolio- und Exitliste", async () => {
    await pruefe("portfolioliste", erzeugePortfolioListePdf(portfolioliste, "de", { entwurf: false }));
    await pruefe("exitliste", erzeugeExitListePdf(exitliste, "en", { entwurf: false }));
  });

  it("lange und breite Tabellen brechen über Seiten um und verlieren keine Zeile", async () => {
    const viele = { ...portfolioliste, zeilen: Array.from({ length: 80 }, (_, i) => ({ ...portfolioliste.zeilen[0]!, organisation: `Beteiligung Nummer ${i + 1} mit langem Namen` })) };
    const liste = await pruefe("portfolioliste-lang", erzeugePortfolioListePdf(viele, "de", { entwurf: false }));
    expect(liste.length).toBeGreaterThan(1);
    expect(liste.at(-1)!.texte.some((s) => s.text.includes("Nummer 80"))).toBe(true);
    const konten = Array.from({ length: 60 }, (_, i) => ({ ...lp.kapitalkonten[0]!, investor: `Investor Nummer ${i + 1} mit langem Namen`, anteil: "0.016666" }));
    const bericht = await pruefe("lp-bericht-lang", erzeugeLpBericht({ ...lp, kapitalkonten: konten }, "de", { entwurf: false }));
    const text = bericht.flatMap((s) => s.texte.map((t) => t.text)).join(" ");
    for (const nr of [1, 30, 60]) expect(text).toContain(`Investor Nummer ${nr} `);
  });

  it("Gremienvorlage", async () => {
    await pruefe("gremienvorlage", erzeugeGremienvorlage(gremien, "de", { entwurf: false }));
  });

  it("PAI-Erklärung und Szenariobericht", async () => {
    await pruefe("pai", erzeugePaiErklaerung(pai, "de", { entwurf: false }));
    await pruefe("szenariobericht", erzeugeSzenarioberichtPdf(szenario, "de", { entwurf: false }));
  });

  it("Beleg, Kontoauszug und Mitteilung", async () => {
    await pruefe(
      "beleg",
      erzeugeBelegPdf(
        { fonds: { name: LANGER_FONDS, kurzname: "BWI II" }, art: "zinsbuchung", sprache: "de", belegnummer: "ZB-2025-000000000007-KORREKTUR", datum: "2026-09-30", betrag: "-987654321098.76", waehrung: "CHF", kopftext: "", fusstext: "", felder: [], mittelherkunft: [], stufen: [], erzeugtAm: "2026-11-20T10:00:00Z" },
        { entwurf: false },
      ),
    );
    // Der Kontoauszug setzt seine Kacheln einzeln (ohne gemeinsame Reihenhöhe); geprüft wird, dass nichts herausläuft.
    await pruefe("kontoauszug", erzeugeKontoauszug(kontoauszug, "de"), { gleicheHoehe: false });
    await pruefe(
      "auswertung",
      erzeugeAuswertungPdf({
        fonds: { name: LANGER_FONDS, kurzname: "BWI II" },
        sicht: "bilanz",
        sprache: "de",
        zeitraumVon: "2026-07-01",
        zeitraumBis: "2026-09-30",
        waehrung: "CHF",
        erzeugtAm: "2026-11-20T10:00:00Z",
        zeilen: [{ ebene: 1, bezeichnungDe: "Forderungen gegen verbundene Unternehmen und Beteiligungsgesellschaften", bezeichnungEn: "Receivables", wert: "-987654321098.76", blatt: true, konten: [{ konto: "1200-000000-KORREKTUR", bezeichnung: LANGER_NAME, saldo: "-987654321098.76", beitrag: "-987654321098.76", regelId: "r1" }] }],
        nichtZugeordnet: [{ konto: "9999", bezeichnung: LANGER_NAME, saldo: "998877665544.33" }],
        abstimmung: [{ bezeichnung: "Portfolio", carraway: "987654321098.76", buchhaltung: "-998877665544.33", differenz: "1986531986643.09" }],
      }),
      { mitKacheln: false },
    );
    await pruefe("mitteilung", erzeugeMitteilung(mitteilung, "de"));
  });
});
