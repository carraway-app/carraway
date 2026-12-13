import { and, eq, inArray, lte } from "drizzle-orm";
import type { AuswertungsEingabe, Befund, DefinitionInhalt, Feld } from "@carraway/berichte";
import { bewertung } from "@carraway/db";
import { ladeKennzahlAuswahl } from "../kpi/auswahl";
import { katalogVersionAm, ladeKatalogVersionen } from "../kpi/wert";
import type { Tx } from "../zeitlimit";

export const BEWERTUNGSTABELLE = "bewertungstabelle";

const METHODEN: Record<string, { de: string; en: string }> = {
  anschaffungskosten: { de: "Anschaffungskosten", en: "Acquisition cost" },
  letzte_runde: { de: "Letzte Finanzierungsrunde", en: "Last financing round" },
  multiplikator: { de: "Multiplikator", en: "Multiples" },
  dcf: { de: "DCF", en: "DCF" },
  sonstige: { de: "Sonstige", en: "Other" },
};

export function bewertungsmethode(methode: string, sprache: "de" | "en") {
  return METHODEN[methode]?.[sprache] ?? methode;
}

export function bewertungsbegruendung(text: string | null, richtlinie: string | null, sprache: "de" | "en") {
  if (richtlinie && (text === `Valuation policy v${richtlinie}` || text === `Bewertungsrichtlinie v${richtlinie}`)) {
    return sprache === "de" ? `Bewertungsrichtlinie v${richtlinie}` : `Valuation policy v${richtlinie}`;
  }
  const fortgeschrieben = /^Fortgeschrieben vom (\d{4}-\d{2}-\d{2})( \(keine Runde mit Anteilen des Fonds\))?$/.exec(text ?? "");
  if (!fortgeschrieben) return text;
  const datum = new Intl.DateTimeFormat(sprache === "de" ? "de-DE" : "en-GB", { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${fortgeschrieben[1]}T00:00:00Z`));
  if (sprache === "de") return `Fortgeschrieben vom ${datum}${fortgeschrieben[2] ?? ""}`;
  return `Carried forward from ${datum}${fortgeschrieben[2] ? " (no round with shares held by the fund)" : ""}`;
}

/**
 * Begründung mit Kennzeichnung eines Ausgangswerts, der als Ausnahme aus einer nicht qualifizierten Runde übernommen wurde (Issue #686), damit die
 * Bewertungstabelle und andere Meldungen mit `bewertungsbegruendung` die Ausnahme nicht verschweigen.
 */
export function mitAusnahme(text: string | null, ausnahme: string | null, sprache: "de" | "en") {
  if (ausnahme === null) return text;
  const kennung = sprache === "de" ? "Ausgangswert als Ausnahme aus einer nicht qualifizierten Runde" : "Starting value taken as an exception from a non-qualifying round";
  return [text, ausnahme ? `${kennung}: ${ausnahme}` : kennung].filter(Boolean).join(" · ");
}

const istBewertung = ({ quelle }: Feld) => quelle.art === "bewertungsdetail" || (quelle.art === "bestand" && quelle.groesse === "bewertung");

export function nurFreigegebeneQuellen(inhalt: DefinitionInhalt) {
  return inhalt.abschnitte.every((a) => a.typ === "tabelle" && a.je === "beteiligung" &&
    a.spalten.every((s) => istBewertung(s) || s.quelle.art === "stammdaten" || s.quelle.art === "kennzahl"));
}

export async function ergaenzeBewertungstabelle(tx: Tx, inhalt: DefinitionInhalt, fondsId: string, stichtag: string): Promise<DefinitionInhalt> {
  const basis = inhalt.abschnitte[0];
  if (!basis || basis.typ !== "tabelle") return inhalt;
  const { standard } = await ladeKennzahlAuswahl(tx, fondsId);
  const katalog = await ladeKatalogVersionen(tx, standard);
  const spalten = standard.flatMap((s, i): Feld[] => {
    const d = katalogVersionAm(katalog.get(s), stichtag);
    if (!d) return [];
    return [{
      id: `kennzahl_${i + 1}`,
      bezeichnung: { de: d.bezeichnungDe, en: d.bezeichnungEn },
      format: d.typ === "ja_nein" ? "text" : d.typ,
      quelle: { art: "kennzahl", schluessel: s, szenario: "ist", zeitraum: "letzter", aggregation: "summe" },
    }];
  });
  const erste = spalten.splice(0, 40 - basis.spalten.length);
  const weitere = [];
  for (let i = 0; i < spalten.length; i += 39) {
    weitere.push({ ...basis, id: `kennzahlen_${i / 39 + 1}`, titel: { de: "Kennzahlen", en: "Metrics" },
      spalten: [basis.spalten[0]!, ...spalten.slice(i, i + 39)] });
  }
  return { ...inhalt, abschnitte: [{ ...basis, spalten: [...basis.spalten, ...erste] }, ...weitere, ...inhalt.abschnitte.slice(1)] };
}

export async function pruefeStichtagsbewertungen(
  tx: Tx, eingabe: AuswertungsEingabe, zeilen: { schluessel: string; art: string }[], stand: Date,
): Promise<Befund[]> {
  const abschnitte = eingabe.definition.abschnitte.filter((a) => (a.typ === "felder" ? a.felder : a.spalten).some(istBewertung));
  if (!abschnitte.length) return [];
  const hatSummen = abschnitte.some((a) => a.typ !== "tabelle" || a.je !== "beteiligung");
  const schluessel = new Set(zeilen.filter((z) => z.art === "zeile").map((z) => z.schluessel));
  const relevant = eingabe.beteiligungen.filter((b) => !b.ausgeschieden &&
    (hatSummen || abschnitte.some((a) => schluessel.has(`${a.id}.${b.id}._zeile`))));
  if (!relevant.length) return [];
  const entwuerfe = new Set((await tx.select({ id: bewertung.beteiligungId }).from(bewertung)
    .where(and(inArray(bewertung.beteiligungId, relevant.map((b) => b.id)), eq(bewertung.stichtag, eingabe.periode.ende),
      eq(bewertung.status, "entwurf"), lte(bewertung.erfasstAm, stand)))).map((r) => r.id));
  return relevant.flatMap((b) => {
    const befunde: Befund[] = [];
    if (b.bewertung?.stichtag !== eingabe.periode.ende) befunde.push({
      regelId: `bewertung_fehlt_${b.id}`, schwere: "warnung", code: "BEWERTUNG_FEHLT", refs: [], params: {},
      meldung: { de: `${b.organisationName}: Freigegebene Bewertung zum Periodenende fehlt.`, en: `${b.organisationName}: No approved valuation at period end.` },
    });
    if (entwuerfe.has(b.id)) befunde.push({
      regelId: `bewertung_entwurf_${b.id}`, schwere: "warnung", code: "BEWERTUNG_ENTWURF", refs: [], params: {},
      meldung: { de: `${b.organisationName}: Ein Bewertungsentwurf ist offen.`, en: `${b.organisationName}: A valuation draft is open.` },
    });
    return befunde;
  });
}
