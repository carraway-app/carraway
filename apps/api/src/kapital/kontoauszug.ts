import type { KontoauszugDaten } from "@carraway/berichte";
import { kontenAusVerteilung } from "../berichte/daten";
import { Decimal } from "@carraway/rechenkern";
import { Fachfehler } from "../fehler";
import { POSITIONSARTEN_JE_ART } from "../instrumente/fondsbewegung";
import { ladeKapitalstand } from "../instrumente/kapitalstand";
import { berechneFondsUebersicht, standardStichtag } from "../kennzahlen/fonds";
import { ladeFonds } from "../schreiben";
import type { Tx } from "../zeitlimit";

export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Kapitalkonten aller Investoren eines Fonds zum Stichtag: eine Quelle für `GET /funds/:id/capital-accounts`, den Kapitalkontoauszug
 * (PDF und Excel, Issue #613) und das Investorenportal. Die Verteilung kommt aus `ladeKapitalstand` und liest nur gebuchte Bewegungen;
 * Entwürfe (Issue #611) liegen in einer eigenen Tabelle und zählen erst nach der Freigabe.
 */
export async function ladeKapitalkonten(tx: Tx, fondsId: string, gewuenscht: string | undefined, stand: string | undefined) {
  const fonds = await ladeFonds(tx, fondsId);
  const stichtag = gewuenscht ?? (await standardStichtag(tx, fondsId, stand));
  const uebersicht = await berechneFondsUebersicht(tx, fondsId, stichtag, stand);
  const verteilung = await ladeKapitalstand(tx, fondsId, uebersicht.stichtag, stand);
  const nav = uebersicht.kennzahlen.nav.wert;
  return { fonds, stichtag: uebersicht.stichtag, nav, verteilung, konten: kontenAusVerteilung(verteilung, nav) };
}

type Kapitalkonten = Awaited<ReturnType<typeof ladeKapitalkonten>>;

/**
 * Datenobjekt des Auszugs aus den Kapitalkonten, optional nur für einzelne Organisationen. Die Zeilen tragen genau die Werte der
 * Kapitalkonten, ohne eigene Rechnung, damit PDF, Excel und API nicht auseinanderlaufen.
 */
export function kontoauszugAus(k: Kapitalkonten, erstelltAm: Date, organisationIds?: readonly string[]): KontoauszugDaten {
  const gewaehlt = organisationIds ? k.konten.filter((konto) => organisationIds.includes(konto.organisationId)) : k.konten;
  if (organisationIds && gewaehlt.length === 0) throw new Fachfehler(404, "investor_not_found", "The investor has no subscription in this fund.");
  return {
    fonds: { name: k.fonds.name, kurzname: k.fonds.kurzname, waehrung: k.fonds.waehrung, anschrift: k.fonds.anschrift ?? null },
    stichtag: k.stichtag,
    erstelltAm: erstelltAm.toISOString(),
    konten: gewaehlt.map((konto) => ({
      organisationId: konto.organisationId,
      investor: konto.investor,
      anteil: konto.anteil,
      zeilen: (
        [
          ["zusage", konto.zusage],
          ["abgerufen", konto.abgerufen],
          ["eingezahlt", konto.eingezahlt],
          ["offen", konto.offen],
          ["offeneZusage", konto.offeneZusage],
          ["ausgeschuettet", konto.ausgeschuettet],
          ["verwaltungsverguetung", konto.verwaltungsverguetung],
          ["fondskosten", konto.fondskosten],
          ["navAnteil", konto.navAnteil],
        ] as const
      ).map(([art, betrag]): { art: string; gruppe: string; betrag: string | null } => ({ art, gruppe: "uebersicht", betrag }))
        .concat(ausschuettungszeilen(konto), ausgleichszeilen(konto)),
      rechenweg: konto.fortschreibung.map((s) => ({ zeichen: s.zeichen, bezeichnung: s.bezeichnung, wert: s.wert })),
    })),
  };
}

/**
 * Aufteilung der Ausschüttungen (Issue #614): Arten, soweit erfasst, ein Rest ohne Aufschlüsselung und der wieder abrufbare Teil, der in
 * der offenen Zusage bereits enthalten ist. Ohne Aufschlüsselung und Wiederabruf entfällt die Gruppe.
 */
function ausschuettungszeilen(konto: Kapitalkonten["konten"][number]) {
  const zeilen: { art: string; gruppe: string; betrag: string | null }[] = [];
  const summeArten = konto.ausschuettungsarten.reduce((s, a) => s.plus(a.betrag), new Decimal(0));
  for (const art of POSITIONSARTEN_JE_ART.ausschuettung) {
    const a = konto.ausschuettungsarten.find((x) => x.art === art);
    if (a) zeilen.push({ art, gruppe: "ausschuettung", betrag: a.betrag });
  }
  const rest = new Decimal(konto.ausgeschuettet).minus(summeArten);
  if (zeilen.length && !rest.isZero()) zeilen.push({ art: "ohneAufschluesselung", gruppe: "ausschuettung", betrag: rest.toFixed(2) });
  if (konto.wiederabrufbar !== "0.00") zeilen.push({ art: "wiederabrufbar", gruppe: "ausschuettung", betrag: konto.wiederabrufbar });
  return zeilen;
}

/**
 * Ausgleich bei weiteren Closings (Issue #615): Anteil am Abgerufenen und Eingezahlten, umverteilte Kosten (beide in den Zeilen oben schon
 * enthalten) und der Ausgleichszins, der neben dem Kapitalkonto steht. Ohne gebuchten Ausgleich entfällt die Gruppe.
 */
function ausgleichszeilen(konto: Kapitalkonten["konten"][number]) {
  const zeilen = [
    { art: "ausgleichKapital", gruppe: "ausgleich", betrag: konto.ausgleichKapital },
    { art: "ausgleichKosten", gruppe: "ausgleich", betrag: konto.ausgleichKosten },
    { art: "ausgleichszins", gruppe: "ausgleich", betrag: konto.ausgleichszins },
  ];
  return zeilen.every((z) => z.betrag === "0.00") ? [] : zeilen;
}

/** Dateiname ohne Sonderzeichen: Auszug, Fonds, Stichtag und beim Einzelauszug der Investor. */
export function kontoauszugDateiname(auszug: KontoauszugDaten, sprache: "de" | "en", einzeln: boolean): string {
  const teile = [sprache === "de" ? "Kapitalkontoauszug" : "Capital-account-statement", auszug.fonds.kurzname, auszug.stichtag, ...(einzeln ? [auszug.konten[0]!.investor] : [])];
  return teile.join("_").replace(/[^\p{L}\p{N}._-]+/gu, "-");
}
