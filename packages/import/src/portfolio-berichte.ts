import { Decimal } from "@carraway/rechenkern";

export type PortfolioBerichtArt = "bwa" | "trialBalance";
export type PortfolioKennzahl = "revenue" | "operating_result" | "preliminary_result" | "cash_position";
export interface BerichtFundstelle {
  page: number;
  quote: string;
}
export interface BerichtVorschlag {
  key: PortfolioKennzahl;
  value: string;
  evidence: BerichtFundstelle[];
}

const BWA_FELDER = [
  ["revenue", "Umsatzerlöse"],
  ["operating_result", "Betriebsergebnis"],
  ["preliminary_result", "Vorläufiges Ergebnis"],
] as const;
const BWA_BETRAG = /^-?(?:\d{1,16}|\d{1,3}(?:\.\d{3}){1,5})(?:,\d{2})?$/;
const XLSX_BETRAG = /^-?\d{1,16}(?:\.\d{1,2})?$/;
const datumFormen = (iso: string) => [iso, iso.split("-").reverse().join(".")];

function betrag(roh: string, excel = false) {
  const text = roh.trim().replace(/^−/, "-");
  if (BWA_BETRAG.test(text) && (!excel || text.includes(","))) {
    return new Decimal(text.replaceAll(".", "").replace(",", ".")).toFixed(2);
  }
  return excel && XLSX_BETRAG.test(text) ? new Decimal(text).toFixed(2) : null;
}

type Seite = { seite: number; text: string };

export function lesePortfolioBericht(
  seiten: readonly Seite[],
  art: PortfolioBerichtArt,
  periode: { start: string; end: string },
  konten: readonly string[],
) {
  const zeilen = seiten.flatMap(({ seite, text }) => text.split("\n").map((zeile) => ({ page: seite, quote: zeile.trim() })));
  const felder: PortfolioKennzahl[] = art === "bwa" ? BWA_FELDER.map(([k]) => k) : ["cash_position"];
  const leer = (status: "period_mismatch" | "unit_mismatch" | "manual_review") => ({
    status, proposals: [] as BerichtVorschlag[], missing: felder,
  });
  const typ = art === "bwa" ? /^(?:BWA|Betriebswirtschaftliche Auswertung)(?:\s|$)/i : /^(?:SuSa|Summen- und Saldenliste)(?:\s|$)/i;
  if (!zeilen.some(({ quote }) => typ.test(quote))) return leer("manual_review");

  const datum = art === "bwa"
    ? /^(?:Berichtszeitraum|Zeitraum)\s*[:\t]\s*(\S+)\s+(?:bis|[-–])\s+(\S+)$/i
    : /^Stichtag\s*[:\t]\s*(\S+)$/i;
  const kopf = zeilen.flatMap(({ quote }) => {
    const m = datum.exec(quote);
    return m ? [m] : [];
  });
  if (!kopf.length || kopf.some((m) => art === "bwa"
    ? !datumFormen(periode.start).includes(m[1]!) || !datumFormen(periode.end).includes(m[2]!)
    : !datumFormen(periode.end).includes(m[1]!))) return leer("period_mismatch");

  const einheiten = zeilen.flatMap(({ quote }) => {
    const m = /^(?:Währung\s*[:\t]\s*|Einheit\s*[:\t]\s*|Beträge in\s+)(.+)$/i.exec(quote);
    return m ? [m[1]!.trim()] : [];
  });
  if (!einheiten.length || einheiten.some((e) => !/^(?:EUR|€)$/i.test(e))) return leer("unit_mismatch");

  const proposals = art === "bwa" ? bwaVorschlaege(zeilen) : saldoVorschlag(seiten, konten);
  return { status: proposals.length ? "review" as const : "manual_review" as const, proposals, missing: felder.filter((f) => !proposals.some((v) => v.key === f)) };
}

function bwaVorschlaege(zeilen: BerichtFundstelle[]): BerichtVorschlag[] {
  return BWA_FELDER.flatMap(([key, label]) => {
    const prefix = new RegExp(`^${label}(?:\\s|:|$)`, "i");
    const passende = zeilen.filter(({ quote }) => prefix.test(quote));
    if (passende.length !== 1) return [];
    const fundstelle = passende[0]!;
    const roh = fundstelle.quote.replace(prefix, "").replace(/^\s*:\s*/, "");
    const value = betrag(roh);
    return value === null ? [] : [{ key, value, evidence: [fundstelle] }];
  });
}

function saldoVorschlag(seiten: readonly Seite[], konten: readonly string[]): BerichtVorschlag[] {
  if (!konten.length || seiten.length !== 1) return [];
  const [seite] = seiten;
  const zeilen = seite!.text.split("\n");
  const kopfindex = zeilen.findIndex((z) => {
    const spalten = z.toLowerCase().split("\t").map((s) => s.trim());
    return spalten.includes("konto") && spalten.filter((s) => s === "saldo" || s === "endsaldo" || s === "schlusssaldo").length === 1;
  });
  if (kopfindex === -1) return [];
  const spalten = zeilen[kopfindex]!.toLowerCase().split("\t").map((s) => s.trim());
  const kontoIndex = spalten.indexOf("konto");
  const saldoIndex = spalten.findIndex((s) => s === "saldo" || s === "endsaldo" || s === "schlusssaldo");
  const fundstellen: BerichtFundstelle[] = [];
  let summe = new Decimal(0);
  for (const konto of konten) {
    const treffer = zeilen.slice(kopfindex + 1).filter((z) => z.split("\t")[kontoIndex]?.trim() === konto);
    if (treffer.length !== 1) return [];
    const z = treffer[0]!;
    const saldo = betrag(z.split("\t")[saldoIndex] ?? "", true);
    if (saldo === null) return [];
    summe = summe.plus(saldo);
    fundstellen.push({ page: seite!.seite, quote: z.slice(0, 500) });
  }
  if (summe.abs().gte("10000000000000000")) return [];
  return [{ key: "cash_position", value: summe.toFixed(2), evidence: fundstellen }];
}
