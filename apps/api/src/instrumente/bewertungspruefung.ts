import { and, asc, desc, eq, inArray, lte } from "drizzle-orm";
import { beteiligung, bewertung, bewertungsreferenz, bewertungsrunde, finanzierungsrunde, fonds, organisation } from "@carraway/db";
import {
  aelterAlsMonate, bewertungsHinweise, Decimal, bewertungsRueckvergleich, niedrigererAnteilspreis, rundenreferenz, werthaltigkeit,
} from "@carraway/rechenkern";
import { ladeKapital } from "../kapital/wasserfall";
import { Fachfehler } from "../fehler";
import { berechneFondsUebersicht } from "../kennzahlen/fonds";
import type { Tx } from "../zeitlimit";
import { waehrungen } from "../waehrung/betrag";
import { kursFuer } from "../waehrung/kurse";
import { fehlendeBerichtigungsabgaenge, ladeVerkaufsdaten } from "./verkaeufe";
import { berechneZustand, buchwertVon, ladeVorgaenge, type BeteiligungZeile } from "./zustand";

const STANDARD = { begruendungMonate: 12, grossMonate: 24, grossProzent: 15 };
type Runde = typeof bewertungsrunde.$inferSelect;
type Bewertung = typeof bewertung.$inferSelect;

export function pruefzeitraum(stichtag: string) {
  const endung = stichtag.slice(5);
  if (endung === "06-30") return { beginn: `${stichtag.slice(0, 4)}-01-01`, jahresende: false };
  if (endung === "12-31") return { beginn: `${stichtag.slice(0, 4)}-07-01`, jahresende: true };
  return null;
}

function unternehmensrunden(tx: Tx, ids: string[], stichtag: string) {
  return tx.select().from(finanzierungsrunde)
    .where(and(inArray(finanzierungsrunde.organisationId, ids), eq(finanzierungsrunde.status, "abgeschlossen"),
      eq(finanzierungsrunde.art, "eigenkapital"), lte(finanzierungsrunde.datum, stichtag)))
    .orderBy(desc(finanzierungsrunde.datum), desc(finanzierungsrunde.erstelltAm), desc(finanzierungsrunde.id));
}

export async function pruefeRundenbegruendung(tx: Tx, b: BeteiligungZeile, entwurf: Bewertung) {
  if (!entwurf.bewertungsrundeId || !pruefzeitraum(entwurf.stichtag)) return;
  const [runde] = await tx.select({ kurzMemos: bewertungsrunde.kurzMemos, pruefpflicht: bewertungsrunde.pruefpflicht }).from(bewertungsrunde).where(eq(bewertungsrunde.id, entwurf.bewertungsrundeId));
  if (!runde?.pruefpflicht) return;
  const memo = runde.kurzMemos[b.id];
  if (memo?.notiz && memo.begruendung) return;
  const [f] = await tx.select({ schwellen: fonds.bewertungspruefung }).from(fonds).where(eq(fonds.id, b.fondsId));
  const [letzte] = await unternehmensrunden(tx, [b.organisationId], entwurf.stichtag).limit(1);
  const zuAlt = aelterAlsMonate(letzte?.datum ?? b.erstinvestment, entwurf.stichtag, (f?.schwellen ?? STANDARD).begruendungMonate);
  if (memo?.notiz && !zuAlt) return;
  const [firma] = await tx.select({ name: organisation.name }).from(organisation).where(eq(organisation.id, b.organisationId));
  const details = { investmentId: b.id, investmentName: firma?.name };
  if (!memo?.notiz) throw new Fachfehler(400, "valuation_round_memo_required", "A short memo is required for this investment.", details);
  throw new Fachfehler(400, "valuation_round_justification_required", "An extended justification is required for an investment without a recent financing round.", details);
}

export async function bewertungIstFreigabebereit(tx: Tx, b: BeteiligungZeile, entwurf: Bewertung) {
  try {
    await pruefeRundenbegruendung(tx, b, entwurf);
    return true;
  } catch (e) {
    if (e instanceof Fachfehler && ["valuation_round_memo_required", "valuation_round_justification_required"].includes(e.code)) return false;
    throw e;
  }
}

async function preiswert(tx: Tx, b: BeteiligungZeile, runde: typeof finanzierungsrunde.$inferSelect) {
  const kapital = await ladeKapital(tx, b, runde.datum);
  const w = await waehrungen(tx, b);
  const kurs = await kursFuer(tx, w.lokal, w.fonds, runde.datum);
  const anteile = kapital.uebertragungFehler.length ? [] : kapital.zeilen.filter((z) => z.ausgegeben && z.diesesFonds).map((z) => z.anteile);
  return rundenreferenz(anteile, runde.preisJeAnteil, kurs.ok ? kurs.faktor : null).vorgeschlagen;
}

function rueckvergleich(art: "financingRound" | "exit", datum: string, neu: string | null, bewertungen: Bewertung[], anteil?: string) {
  const vorher = bewertungen.find((v) => (v.status === "freigegeben" || v.status === "ersetzt") && v.stichtag < datum &&
    (v.freigegebenAm?.toISOString().slice(0, 10) ?? v.stichtag) <= datum &&
    (!v.ersetztAm || v.ersetztAm.toISOString().slice(0, 10) >= datum));
  return { art, datum, neuerWert: neu, bewertungsdatum: vorher?.stichtag ?? null, ...bewertungsRueckvergleich(vorher?.wert ?? null, neu, anteil) };
}

export async function ladeBewertungspruefung(tx: Tx, runde: Runde) {
  const zeitraum = pruefzeitraum(runde.stichtag);
  if (!zeitraum) return null;
  const [f] = await tx.select({ schwellen: fonds.bewertungspruefung, waehrung: fonds.waehrung }).from(fonds).where(eq(fonds.id, runde.fondsId));
  const schwellen = f?.schwellen ?? STANDARD;
  const stichtag = runde.stichtag;
  const uebersicht = await berechneFondsUebersicht(tx, runde.fondsId, stichtag);
  const nav = uebersicht.kennzahlen.nav.wert;
  const kopf = { fondsId: runde.fondsId, pruefschwellen: schwellen, pruefpflicht: runde.pruefpflicht, navFehlt: nav === null, navNichtPositiv: nav !== null && new Decimal(nav).lte(0),
    waehrung: f?.waehrung ?? "EUR", ...zeitraum };
  const bestand = await tx.select().from(beteiligung)
    .where(and(eq(beteiligung.fondsId, runde.fondsId), lte(beteiligung.erstinvestment, stichtag))).orderBy(asc(beteiligung.id));
  const ids = bestand.map((b) => b.id);
  if (!ids.length) return { ...kopf, positionen: [] };
  const positionen = [];
  const runden = await unternehmensrunden(tx, [...new Set(bestand.map((b) => b.organisationId))], stichtag);
  const bewertungen = await tx.select().from(bewertung).where(and(inArray(bewertung.beteiligungId, ids), lte(bewertung.stichtag, stichtag)))
    .orderBy(desc(bewertung.stichtag), desc(bewertung.freigegebenAm), desc(bewertung.erfasstAm));
  const referenzen = await tx.select().from(bewertungsreferenz).where(and(inArray(bewertungsreferenz.beteiligungId, ids), lte(bewertungsreferenz.stichtag, stichtag)))
    .orderBy(desc(bewertungsreferenz.stichtag), desc(bewertungsreferenz.erstelltAm));

  for (const stand of uebersicht.beteiligungen) {
    const b = bestand.find((b) => b.id === stand.id)!;
    const eigene = bewertungen.filter((v) => v.beteiligungId === b.id);
    const v = eigene.find((v) => v.status === "entwurf" && v.stichtag === stichtag) ?? eigene.find((v) => v.status === "freigegeben");
    const markt = runden.filter((x) => x.organisationId === b.organisationId);
    const neueste = markt[0];
    const memo = runde.kurzMemos[b.id] ?? null;
    const { verkaeufe } = await ladeVerkaufsdaten(tx, b.id, { stichtag });
    const wirksam = verkaeufe.filter((x) => x.zaehltBuchwertabgang);
    const exits = wirksam.filter((x) => x.datum >= zeitraum.beginn);
    if (stand.status !== "aktiv" && !exits.length) continue;
    const fairValue = stand.status === "aktiv" ? v?.wert ?? null : null;
    const hinweise = bewertungsHinweise({ ...schwellen, seit: neueste?.datum ?? b.erstinvestment, stichtag, fairValue, nav: uebersicht.kennzahlen.nav.wert });
    const vergleiche = [];
    for (const x of markt.filter((r) => r.datum >= zeitraum.beginn)) {
      vergleiche.push(rueckvergleich("financingRound", x.datum, await preiswert(tx, b, x), eigene));
    }
    for (const x of exits) {
      // Bei einem Teilverkauf eines Einzelinstruments fehlt ein separater freigegebener Wert dieses Instruments.
      vergleiche.push(rueckvergleich("exit", x.datum, x.kaufpreis, x.instrumentId ? [] : eigene, x.anteilVerkauft));
    }
    let hgb = null;
    if (zeitraum.jahresende && stand.status === "aktiv") {
      const abgang = wirksam.reduce((s, x) => s.plus(x.buchwertAbgang), new Decimal(0));
      const vorgaenge = (await ladeVorgaenge(tx, b.id)).filter((g) => g.valuta <= stichtag);
      const z = berechneZustand(vorgaenge, abgang);
      const historisch = await fehlendeBerichtigungsabgaenge(tx, b.id, vorgaenge, stichtag);
      const abschreibungen = [...historisch.values()].reduce((s, a) => s.minus(a), z.wertberichtigungen);
      const pruefung = referenzen.find((r) => r.beteiligungId === b.id && r.stichtag >= zeitraum.beginn && r.rundenpruefung)?.rundenpruefung;
      const downRound = markt.some((x) => x.datum >= zeitraum.beginn &&
        niedrigererAnteilspreis(x.preisJeAnteil, markt.find((r) => r.datum < x.datum)?.preisJeAnteil ?? null) === true)
        || (pruefung?.lowerThanReference ?? pruefung?.lowerPrice) === true;
      const abschlag = (v?.bogen?.discountPercent ?? 0) > 0;
      hgb = {
        ...werthaltigkeit({ fairValue, buchwert: buchwertVon(z).wert, abschreibungen,
          nebenkosten: memo?.nebenkosten ?? "0", abschlag, downRound }), hatAbschlag: abschlag, downRound,
      };
    }
    positionen.push({
      beteiligungId: b.id, organisationId: b.organisationId, organisation: stand.organisation.name, fairValue, letzteFinanzierungsrunde: neueste?.datum ?? null,
      aktiv: stand.status === "aktiv", instrumentId: stand.instrumente?.filter((i) => i.status === "aktiv").length === 1
        ? stand.instrumente.find((i) => i.status === "aktiv")!.id : null, ...hinweise, memo, hgb, vergleiche: vergleiche.sort((a, b) => b.datum.localeCompare(a.datum)),
    });
  }
  return { ...kopf, positionen };
}
