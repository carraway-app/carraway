import { bewertungIstFreigabebereit } from "../instrumente/bewertungspruefung";
import { sendeBewertungWartet } from "../mail/benachrichtigung";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { bewertungsreferenz, bewertungsrichtlinie, finanzierungsrunde, kennzahlDefinition, kennzahlWert, type Bewertungsbogen, type Db } from "@carraway/db";
import { Decimal, faktorAlsZahl, niedrigererAnteilspreis, rundenreferenz } from "@carraway/rechenkern";
import { darfFondsSehen } from "../rechte/sichtbarkeit";
import { pruefe } from "../pruefung";
import { Fachfehler } from "../fehler";
import { aendereEntwurf, legeEntwurfAn } from "../instrumente/bewertung";
import { pruefeStichtag } from "../instrumente/stichtag";
import { sperreBeteiligung, type BeteiligungZeile } from "../instrumente/zustand";
import { portfolioAnApi, portfolioMetrikVonApi } from "../portfolio-vertrag";
import { pruefePortfolio } from "../portfolio-pruefung";
import { idParam, schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { ladeKapital, ladeBeteiligungKurz } from "../kapital/wasserfall";
import { waehrungen } from "../waehrung/betrag";
import { kursFuer } from "../waehrung/kurse";

const text = z.string().trim().min(1).max(500);
const key = z.string().regex(/^[a-z][a-z0-9_]{1,59}$/);
const geld = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const version = z.number().int().positive();
const policySchema = z.object({
  name: text,
  criteria: z.array(z.object({
    key,
    question: text,
    help: z.string().trim().max(2000),
    levels: z.array(z.object({ label: text, discountPercent: z.number().int().min(1).max(100) })).max(20),
    observation: text,
    metrics: z.array(key).max(20),
  })).min(1).max(30),
  roundChecks: z.array(text).max(20),
  allowLowerPriceReference: z.boolean().optional(),
}).refine((p) => new Set(p.criteria.map((k) => k.key)).size === p.criteria.length &&
  p.criteria.every((k) => new Set(k.levels.map((s) => s.discountPercent)).size === k.levels.length));

const referenceSchema = z.object({
  asOfDate: z.iso.date(),
  value: geld.optional(),
  source: z.enum(["entry", "financingRound", "manual"]),
  justification: text,
  /**
   * `exception`: eine nicht qualifizierte Runde, die auch die Ausnahme der Richtlinie nicht erfüllt, bewusst als Ausgangswert übernehmen (Issue #686).
   * Die Begründung (`justification`) ist die Begründung der Ausnahme; die Übernahme ist in Historie, Bogen, Liste und Bewertungstabelle gekennzeichnet.
   */
  round: z.object({ id: z.uuid(), policyVersion: version, qualified: z.boolean(), checks: z.array(z.boolean()).max(20), exception: z.boolean().optional() }).optional(),
}).refine((r) => r.source === "financingRound"
  ? r.round !== undefined
  : r.round === undefined && r.value !== undefined);

const referencePreviewSchema = z.object({ asOfDate: z.iso.date(), roundId: z.uuid(), policyVersion: z.coerce.number().int().positive() });

const sheetSchema = z.object({
  draftId: z.uuid().optional(),
  asOfDate: z.iso.date(),
  policyVersion: version,
  referenceId: z.uuid(),
  value: geld.optional(),
  justification: z.string().trim().max(2000),
  /** Begründung eines vom Vorschlag abweichenden Werts; Pflicht, sobald `value` abweicht. */
  overrideJustification: z.string().trim().max(2000).optional(),
  answers: z.array(z.object({
    key,
    answer: z.string().trim().max(2000),
    level: z.number().int().min(0).max(100).nullable(),
    evidence: z.string().trim().max(2000),
    notes: z.string().trim().max(2000),
  })).max(30),
});
type Blatt = z.infer<typeof sheetSchema>;

async function ladeRichtlinie(tx: Tx, nummer: number) {
  const [regel] = await tx.select().from(bewertungsrichtlinie).where(eq(bewertungsrichtlinie.version, nummer));
  if (!regel) throw new Fachfehler(404, "valuation_policy_missing", "Valuation policy version not found.");
  return regel;
}

function richtlinieAnApi(r: typeof bewertungsrichtlinie.$inferSelect) {
  return {
    version: r.version, name: r.name, criteria: r.kriterien, roundChecks: r.rundenpruefpunkte, allowLowerPriceReference: r.niedrigereRundenreferenz,
    createdBy: r.erstelltVon, createdAt: r.erstelltAm.toISOString(),
  };
}

export function bewertungsrichtlinieRouten(db: Db) {
  return new Hono()
    .get("/", async (c) => {
      const daten = await lese(db, (tx) => tx.select().from(bewertungsrichtlinie).orderBy(desc(bewertungsrichtlinie.version)));
      return c.json(daten.map(richtlinieAnApi));
    })
    .post("/", pruefe("json", policySchema), async (c) => {
      const e = c.req.valid("json");
      const regel = await schreibe(db, c, async (tx, protokoll) => {
        const [neu] = await tx.insert(bewertungsrichtlinie)
          .values({ name: e.name, kriterien: e.criteria, rundenpruefpunkte: e.roundChecks, niedrigereRundenreferenz: e.allowLowerPriceReference ?? false, erstelltVon: protokoll.akteur }).returning();
        await protokoll("anlegen", "bewertungsrichtlinie", neu!.id, null, neu);
        return neu!;
      });
      return c.json(richtlinieAnApi(regel), 201);
    });
}

const referenzen = (tx: Tx, id: string, filter?: ReturnType<typeof and>) => tx.select().from(bewertungsreferenz)
  .where(and(eq(bewertungsreferenz.beteiligungId, id), filter))
  .orderBy(desc(bewertungsreferenz.stichtag), desc(bewertungsreferenz.erstelltAm), desc(bewertungsreferenz.id));

type Vergleichsquelle = "reference" | "previousRound";

/**
 * Vorschau einer Runde als Ausgangswert. Der Anteilspreis wird mit dem der geltenden Rundenreferenz verglichen. Hat der geltende
 * Ausgangswert keinen Rundenpreis (Einstieg, manuell), gilt der Preis der jüngsten früheren Eigenkapitalrunde (jede abgeschlossene
 * Eigenkapitalrunde hat einen Anteilspreis). Ohne frühere Runde gibt es keinen Vergleich. So kann die Ausnahme der Richtlinie für einen niedrigeren
 * Anteilspreis auch ohne Rundenreferenz greifen (Entscheidung 541).
 */
async function rundenentwurf(tx: Tx, b: BeteiligungZeile, stichtag: string, rundeId: string, regel: Awaited<ReturnType<typeof ladeRichtlinie>>, sperren = false) {
  const rundenabfrage = tx.select().from(finanzierungsrunde)
    .where(and(eq(finanzierungsrunde.id, rundeId), eq(finanzierungsrunde.organisationId, b.organisationId),
      eq(finanzierungsrunde.status, "abgeschlossen"), eq(finanzierungsrunde.art, "eigenkapital"), lte(finanzierungsrunde.datum, stichtag)));
  const [runde] = await (sperren ? rundenabfrage.for("share") : rundenabfrage);
  if (!runde) throw new Fachfehler(404, "valuation_financing_round_missing", "Completed financing round not found.");
  const frueher = () => tx.select({ preis: finanzierungsrunde.preisJeAnteil, name: finanzierungsrunde.bezeichnung, datum: finanzierungsrunde.datum })
    .from(finanzierungsrunde)
    .where(and(eq(finanzierungsrunde.organisationId, b.organisationId), eq(finanzierungsrunde.status, "abgeschlossen"),
      eq(finanzierungsrunde.art, "eigenkapital"), lt(finanzierungsrunde.datum, runde.datum)))
    .orderBy(desc(finanzierungsrunde.datum), desc(finanzierungsrunde.erstelltAm), asc(finanzierungsrunde.id)).limit(1);
  const [alt] = await frueher();
  const [referenz] = await referenzen(tx, b.id, and(lte(bewertungsreferenz.stichtag, stichtag), isNotNull(bewertungsreferenz.wert))).limit(1);
  const referenzRunde = referenz?.rundenpruefung;
  const [rundeDerReferenz] = referenzRunde ? await tx.select({ preis: finanzierungsrunde.preisJeAnteil, name: finanzierungsrunde.bezeichnung, datum: finanzierungsrunde.datum })
    .from(finanzierungsrunde).where(and(eq(finanzierungsrunde.id, referenzRunde.roundId), eq(finanzierungsrunde.organisationId, b.organisationId))) : [];
  let vergleichspreis = referenzRunde ? referenzRunde.calculation?.sharePrice ?? rundeDerReferenz?.preis ?? null : null;
  let vergleichsquelle: Vergleichsquelle | null = vergleichspreis === null ? null : "reference";
  if (vergleichspreis === null && alt?.preis != null) {
    vergleichspreis = alt.preis;
    vergleichsquelle = "previousRound";
  }
  const lowerThanReference = niedrigererAnteilspreis(runde.preisJeAnteil, vergleichspreis);
  const kapital = await ladeKapital(tx, b, stichtag);
  const w = await waehrungen(tx, b);
  const kurs = await kursFuer(tx, w.lokal, w.fonds, stichtag);
  const anteile = kapital.uebertragungFehler.length ? [] : kapital.zeilen.filter((z) => z.ausgegeben && z.diesesFonds).map((z) => z.anteile);
  const rechnung = rundenreferenz(anteile, runde.preisJeAnteil, kurs.ok ? kurs.faktor : null);
  return {
    // Kontext für die Anzeige: gewählte Runde, Vorrunde, geltender Ausgangswert und der Tag, zu dem die Anteile zählen.
    round: { name: runde.bezeichnung, date: runde.datum },
    previousRound: alt ? { name: alt.name, date: alt.datum } : null,
    reference: referenz ? {
      asOfDate: referenz.stichtag, source: referenz.herkunft, value: referenz.wert,
      round: rundeDerReferenz ? { name: rundeDerReferenz.name, date: rundeDerReferenz.datum } : null,
    } : null,
    sharesAsOf: stichtag,
    previousSharePrice: alt?.preis ?? null,
    referenceSharePrice: vergleichspreis,
    comparisonSource: vergleichsquelle,
    referenceValue: referenz?.wert ?? null,
    lowerPrice: niedrigererAnteilspreis(runde.preisJeAnteil, alt?.preis ?? null),
    lowerThanReference,
    eligibleWithoutQualification: regel.niedrigereRundenreferenz && lowerThanReference === true,
    calculation: {
      shares: rechnung.anteile, sharePrice: rechnung.preisJeAnteil, proposedValue: rechnung.vorgeschlagen,
      currency: w.fonds, localCurrency: w.lokal, rate: kurs.ok ? faktorAlsZahl(kurs.faktor) : null,
    },
  };
}

async function pruefeRunde(tx: Tx, b: BeteiligungZeile, stichtag: string, e: NonNullable<z.infer<typeof referenceSchema>["round"]>) {
  const regel = await ladeRichtlinie(tx, e.policyVersion);
  if (regel.rundenpruefpunkte.length !== e.checks.length || (e.qualified && e.checks.some((antwort) => !antwort))) {
    throw new Fachfehler(400, "valuation_round_checks_invalid", "Complete the policy checks before marking a round as qualified.");
  }
  // Gespeichert werden Entscheidung, Vergleichspreis mit Herkunft und Rechnung; der Anzeigekontext der Vorschau bleibt draußen.
  const {
    eligibleWithoutQualification, previousSharePrice: _vorpreis, referenceSharePrice, comparisonSource, referenceValue: _referenzwert,
    round: _runde, previousRound: _vorrunde, reference: _referenz, sharesAsOf: _anteileZum, ...vorschau
  } = await rundenentwurf(tx, b, stichtag, e.id, regel, true);
  const eligible = e.qualified || eligibleWithoutQualification;
  // Eine Ausnahme gibt es nur für eine Runde, die weder qualifiziert noch durch die Option der Richtlinie zulässig ist.
  if (e.exception && eligible) throw new Fachfehler(400, "valuation_round_exception_not_needed", "The round is eligible; an exception is not needed.");
  return {
    ...vorschau,
    comparisonSharePrice: referenceSharePrice,
    comparisonSource,
    roundId: e.id,
    policyVersion: regel.version,
    qualified: e.qualified,
    eligible,
    ...(e.exception ? { exception: true } : {}),
    checks: regel.rundenpruefpunkte.map((question, i) => ({ question, passed: e.checks[i]! })),
  };
}

async function datenpunkte(tx: Tx, id: string, stichtag: string, schluessel: string[]): Promise<Bewertungsbogen["metrics"]> {
  const jahr = Number(stichtag.slice(0, 4));
  const quartalsbeginn = Math.floor((Number(stichtag.slice(5, 7)) - 1) / 3) * 3;
  const vorquartal = new Date(Date.UTC(jahr, quartalsbeginn, 0)).toISOString().slice(0, 10);
  const werte = schluessel.length ? await tx.select({ key: kennzahlDefinition.schluessel, wert: kennzahlWert })
    .from(kennzahlWert).innerJoin(kennzahlDefinition, eq(kennzahlDefinition.id, kennzahlWert.definitionId))
    .where(and(eq(kennzahlWert.beteiligungId, id), inArray(kennzahlWert.periodeEnde, [stichtag, vorquartal]), eq(kennzahlWert.szenario, "ist"),
      eq(kennzahlWert.status, "bestaetigt"), isNull(kennzahlWert.verworfenAm), inArray(kennzahlDefinition.schluessel, schluessel.map(portfolioMetrikVonApi))))
    .orderBy(desc(kennzahlWert.bestaetigtAm), desc(kennzahlWert.folge)) : [];
  const punkt = (key: string, ende: string) => {
    const w = werte.find((z) => z.key === portfolioMetrikVonApi(key) && z.wert.periodeEnde === ende)?.wert;
    return { id: w?.id ?? null, value: w?.wert ?? null, periodStart: w?.periodeBeginn ?? null, periodEnd: w?.periodeEnde ?? null };
  };
  return schluessel.map((key) => ({ key, ...punkt(key, stichtag), previous: punkt(key, vorquartal) }));
}

export function berechneBogen(
  kriterien: typeof bewertungsrichtlinie.$inferSelect["kriterien"],
  referenzwert: string,
  eingaben: Blatt["answers"],
) {
  const nachKey = new Map(eingaben.map((a) => [a.key, a]));
  if (nachKey.size !== eingaben.length || eingaben.some((a) => !kriterien.some((k) => k.key === a.key &&
    (a.level === null || a.level === 0 || k.levels.some((s) => s.discountPercent === a.level))))) {
    throw new Fachfehler(400, "valuation_answers_invalid", "Answers must use distinct criteria and levels from the policy version.");
  }
  const answers = kriterien.map(({ key }) => nachKey.get(key) ?? { key, answer: "", level: null, evidence: "", notes: "" });
  const discountPercent = Math.max(0, ...answers.map((a) => a.level ?? 0));
  const proposedValue = new Decimal(referenzwert).times(100 - discountPercent).div(100).toFixed(2);
  const missingCriteria = answers.filter((a) => !a.answer || a.level === null).map((a) => `criterion:${a.key}`);
  return { answers, discountPercent, proposedValue, missingCriteria };
}

export function beteiligungRichtlinieRouten(db: Db) {
  return new Hono()
    .get("/:id/valuation-references", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const daten = await lese(db, (tx) => referenzen(tx, id));
      return c.json(daten.map((r) => ({
        id: r.id, asOfDate: r.stichtag, value: r.wert, source: r.herkunft, justification: r.begruendung, round: r.rundenpruefung,
      })));
    })
    .get("/:id/valuation-reference-preview", pruefePortfolio("param", idParam), pruefe("query", referencePreviewSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("query");
      const vorschau = await lese(db, async (tx) => rundenentwurf(tx, await ladeBeteiligungKurz(tx, id), e.asOfDate, e.roundId, await ladeRichtlinie(tx, e.policyVersion)));
      return c.json(vorschau);
    })
    .post("/:id/valuation-references", pruefePortfolio("param", idParam), pruefe("json", referenceSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const neu = await schreibe(db, c, async (tx, protokoll) => {
        const b = await sperreBeteiligung(tx, id);
        await pruefeStichtag(tx, b.fondsId, e.asOfDate, "asOfDate");
        const rundenpruefung = e.round ? await pruefeRunde(tx, b, e.asOfDate, e.round) : null;
        const uebernommen = rundenpruefung?.eligible === true || rundenpruefung?.exception === true;
        const wert = uebernommen ? e.value ?? rundenpruefung!.calculation.proposedValue : e.value ?? null;
        if (rundenpruefung?.exception && wert === null) {
          throw new Fachfehler(400, "valuation_round_exception_value_missing", "Enter the reference value; the round gives no proposal.");
        }
        if (rundenpruefung && uebernommen !== (wert !== null)) {
          throw new Fachfehler(400, "valuation_round_reference_invalid", "An eligible round requires a reference value. Other rounds record the review only.");
        }
        const [r] = await tx.insert(bewertungsreferenz).values({
          beteiligungId: id, stichtag: e.asOfDate, wert, herkunft: e.source,
          begruendung: e.justification, rundenpruefung, erstelltVon: protokoll.akteur,
        }).returning();
        await protokoll("anlegen", "bewertungsreferenz", r!.id, null, r);
        // Eigener Eintrag im Änderungsprotokoll, damit die Ausnahme dort ohne Blick in die Prüfung auffällt.
        if (rundenpruefung?.exception) await protokoll("ausnahme", "bewertungsreferenz", r!.id, null, { exception: true, roundId: rundenpruefung.roundId, value: wert, justification: e.justification });
        return r!;
      });
      return c.json({ id: neu.id }, 201);
    })
    .post("/:id/valuation-sheets", pruefePortfolio("param", idParam), pruefe("json", sheetSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const entwurf = await schreibe(db, c, async (tx, protokoll) => {
        const b = await sperreBeteiligung(tx, id);
        await pruefeStichtag(tx, b.fondsId, e.asOfDate, "asOfDate");
        const regel = await ladeRichtlinie(tx, e.policyVersion);
        const [r] = await referenzen(tx, id, and(lte(bewertungsreferenz.stichtag, e.asOfDate), isNotNull(bewertungsreferenz.wert))).limit(1);
        if (r && r.id !== e.referenceId) throw new Fachfehler(409, "valuation_reference_stale", "Reload the latest reference value for this date.");
        if (!r?.wert) throw new Fachfehler(400, "valuation_reference_missing", "Select an eligible reference value.");
        const { missingCriteria, ...berechnung } = berechneBogen(regel.kriterien, r.wert, e.answers);
        const schluessel = [...new Set(regel.kriterien.flatMap((k) => k.metrics))];
        if (schluessel.length && !darfFondsSehen(c, b.fondsId, "kennzahlen")) {
          throw new Fachfehler(403, "forbidden", "The valuation sheet requires access to the fund metrics.");
        }
        const metrics = await datenpunkte(tx, id, e.asOfDate, schluessel);
        if (missingCriteria.length && !e.justification) {
          throw new Fachfehler(400, "valuation_incomplete_justification", "A justification is required for a proposal with incomplete criteria.");
        }
        const wert = e.value ?? berechnung.proposedValue;
        const abweichung = !new Decimal(wert).equals(berechnung.proposedValue);
        if (abweichung && !e.overrideJustification) {
          throw new Fachfehler(400, "valuation_override_justification", "A justification of the difference is required for a value other than the proposal.");
        }
        const bogen: Bewertungsbogen = {
          policyVersion: regel.version, referenceId: r.id, referenceValue: r.wert, ...berechnung, metrics,
          missing: [...metrics.filter((m) => m.value === null).map((m) => m.key), ...missingCriteria],
          ...(abweichung ? { overrideJustification: e.overrideJustification! } : {}),
          // Ausgangswert als markierte Ausnahme (Issue #686): Liste, Bogen und Bewertungstabelle zeigen sie; wer sie gesetzt hat, gibt nicht frei.
          ...(r.rundenpruefung?.exception ? { referenceException: true, referenceExceptionJustification: r.begruendung, referenceExceptionBy: r.erstelltVon } : {}),
        };
        // Ohne allgemeine Begründung trägt die Bewertung die Begründung der Abweichung, damit Liste und Meldungen sie zeigen.
        const werte = { wert, methode: "sonstige" as const, begruendung: e.justification || bogen.overrideJustification || `Bewertungsrichtlinie v${regel.version}` };
        const bewertung = e.draftId
          ? await aendereEntwurf(tx, protokoll, e.draftId, { ...werte, bogen: { beteiligungId: id, stichtag: e.asOfDate, inhalt: bogen } })
          : (await legeEntwurfAn(tx, protokoll, id, { ...werte, stichtag: e.asOfDate, bogen })).bewertung;
        if (c.get("mail") && await bewertungIstFreigabebereit(tx, b, bewertung)) {
          await sendeBewertungWartet(tx, protokoll, c.get("mail"), { ...bewertung, fondsId: b.fondsId });
        }
        return bewertung;
      });
      return e.draftId ? c.json(portfolioAnApi(entwurf), 200) : c.json(portfolioAnApi(entwurf), 201);
    });
}
