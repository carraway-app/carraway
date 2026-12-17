import { pruefeMcpStand } from "../anmeldung/erweiterungs-zugang";
import { einmaligeAntwort } from "../idempotenz";
import { portfolioAnApi } from "../portfolio-vertrag";
import { pruefe } from "../pruefung";
import { pruefePortfolio } from "../portfolio-pruefung";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  beteiligung,
  beteiligungKennzahlAuswahl,
  beteiligungKennzahlSchwellen,
  fonds,
  fondsKennzahl,
  kennzahlAbfrage,
  kennzahlAbfragePosition,
  kennzahlAbfragePlan,
  kennzahlAggregation,
  kennzahlDefinition,
  kennzahlKategorie,
  kennzahlPeriodizitaet,
  kennzahlSzenario,
  kennzahlTyp,
  kennzahlWert,
  organisation,
  providerSuggestion,
  type Db,
  type KennzahlDefinition,
  type KennzahlPflichtBedingung,
} from "@carraway/db";
import { berechnePortfolioRunwayMitVorquartal, geltendeWerte, istZahlentyp, kpiAbweichung, kpiPeriodenart, kpiVerdichte, kpiZeitraumAus, kpiZeitraumPasst, type KpiPeriodenart, type KpiTyp, type KpiZeile } from "@carraway/rechenkern";
import { Fachfehler, fehlerAntwort } from "../fehler";
import { KONTOSTAND, ladeAbfragePositionen, MITTELABFLUSS, monatImQuartal, pflichtRegel, pruefePflichtBedingung, type PflichtGrund } from "../kpi/abfrage-position";
import { bestaetigeKennzahlWerte, geltendeDefinition, katalogVersionAm, ladeKatalogVersionen, kanonischerWert, legeKennzahlEntwurfAn, ohneToken, pruefeZeitraum } from "../kpi/wert";
import { ladeKennzahlAuswahl } from "../kpi/auswahl";
import { pruefeSchwellen, schwellenSchema, schwellenStatus } from "../kpi/schwellen";
import { verdichteZeitreihe } from "../kpi/verdichtung";
import type { MailKontext } from "../mail/auftraege";
import { kennzahlEmpfaenger, sendeKennzahlLink } from "../mail/benachrichtigung";
import { heute, idParam, ladeFonds, optionalerText, schreibe, type Protokollant } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { fondsSichtbar } from "../rechte/sichtbarkeit";
import { dekodiereCursor, seite, seitenFelder } from "../seitenweise";

/**
 * Kennzahlen der Portfoliounternehmen: Katalog, Auswahl je Fonds, Werte mit Bestätigung, Zeitreihen mit Abweichungen, Anfragen an
 * Unternehmen (Link ohne Konto; die öffentliche Seite steht in `extern.ts`) und die Übersicht je Fonds. Die Berechtigungstabelle
 * (`rechte/tabelle.ts`) ordnet die Routen ein: `kennzahlRouten` unter `/kennzahlen`, `beteiligungKennzahlRouten` unter `/beteiligungen/:id`,
 * `fondsKennzahlRouten` unter `/fonds/:id`.
 */

const SCHLUESSEL = z.string().regex(/^[a-z][a-z0-9_]{1,59}$/, "Key of lowercase letters, digits and underscores");
const datum = z.iso.date();
const wertText = z.string().max(2100);

const pflichtBedingungSchema = z.discriminatedUnion("art", [
  z.strictObject({ art: z.literal("metric"), schluessel: SCHLUESSEL }),
  z.strictObject({ art: z.literal("runway") }),
]);

const definitionSchema = z.object({
  schluessel: SCHLUESSEL,
  bezeichnungDe: z.string().trim().min(1).max(200),
  bezeichnungEn: z.string().trim().min(1).max(200),
  einheit: z.string().trim().max(30),
  typ: z.enum(kennzahlTyp.enumValues),
  kategorie: z.enum(kennzahlKategorie.enumValues),
  periodizitaet: z.enum(kennzahlPeriodizitaet.enumValues),
  aggregation: z.enum(kennzahlAggregation.enumValues),
  thresholds: schwellenSchema.nullable().optional(),
  pflicht: z.boolean().default(false),
  /** Pflicht nur bei erfüllter Bedingung (Issue #699): Kennzahl mit kritischer Schwelle oder Runway unter der Warnschwelle des Fonds; `null` entfernt die Bedingung. */
  pflichtBedingung: pflichtBedingungSchema.nullable().optional(),
  reihenfolge: z.number().int().min(0).max(100_000).default(0),
  gueltigAb: datum.optional(),
  regelwerk: optionalerText(300),
  erlaeuterungDe: optionalerText(1500),
  erlaeuterungEn: optionalerText(1500),
  fachlichGeprueft: z.boolean().optional(),
});
/** Neue Version: Schlüssel, Typ und Kategorie bleiben (Zeitreihen und Werte behalten ihre Bedeutung). */
const versionSchema = definitionSchema.omit({ schluessel: true, typ: true, kategorie: true }).partial();
const schluesselParam = z.object({ schluessel: SCHLUESSEL });
const katalogAbfrage = z.object({ alle: z.enum(["true", "false"]).default("false"), date: datum.optional() });

export const MAX_FONDS_KENNZAHLEN = 100;
const beteiligungAuswahlSchema = z.object({
  overrides: z.array(z.object({ key: SCHLUESSEL, included: z.boolean() })).max(2 * MAX_FONDS_KENNZAHLEN),
});
const auswahlSchema = z.object({ schluessel: z.array(SCHLUESSEL).max(MAX_FONDS_KENNZAHLEN) });

const neuerWertSchema = z.object({
  confirm: z.boolean().optional(),
  schluessel: SCHLUESSEL,
  periodeBeginn: datum,
  periodeEnde: datum,
  szenario: z.enum(kennzahlSzenario.enumValues),
  wert: wertText,
  kommentar: optionalerText(1000),
  /** Wert ist geschätzt (ESG-Datenpunkte) und die Quelle dazu. */
  geschaetzt: z.boolean().optional(),
  quellenangabe: optionalerText(500),
});
const wertAenderung = z.object({ confirm: z.boolean().optional(), wert: wertText.optional(), kommentar: optionalerText(1000), geschaetzt: z.boolean().optional(), quellenangabe: optionalerText(500) });

const reiheAbfrage = z.object({
  granularity: z.enum(["month", "quarter", "year"]).optional(),
  von: datum.optional(),
  bis: datum.optional(),
  szenario: z.enum(kennzahlSzenario.enumValues).optional(),
  stand: z.iso.datetime({ offset: true }).optional(),
});

const neueAbfrageSchema = z.object({
  periodeBeginn: datum,
  periodeEnde: datum,
  faelligAm: datum,
  /** Gewünschte Kennzahlen; ohne Angabe der Satz des Unternehmens. */
  schluessel: z.array(SCHLUESSEL).min(1).max(3 * MAX_FONDS_KENNZAHLEN).optional(),
  sprache: z.enum(["de", "en"]).default("de"),
  hinweis: optionalerText(500),
  /** Gültigkeit des Links in Tagen, höchstens 30. */
  gueltigTage: z.number().int().min(1).max(30).default(30),
  /** Link per Mail an diese Kontaktperson des Unternehmens senden (Etappe 17); der Link bleibt in der Antwort kopierbar. */
  empfaengerPersonId: z.uuid().optional(),
});
const planSchema = z.object({
  period: z.enum(["monthly", "quarterly"]),
  recipientId: z.uuid().nullable(),
  dueDays: z.number().int().min(1).max(28),
  language: z.enum(["de", "en"]),
  active: z.boolean(),
});

async function planAnApi(tx: Tx, p: typeof kennzahlAbfragePlan.$inferSelect) {
  return { period: p.periodizitaet, recipientId: p.personId, dueDays: p.faelligTage, language: p.sprache, active: p.aktiv, recipientValid: Boolean(await kennzahlEmpfaenger(tx, p.beteiligungId, p.personId)) };
}
const perMailSchema = z.object({ personId: z.uuid() });
const uebersichtAbfrage = z.object({ periode: z.string().max(10) });
const abfrageListeAbfrage = z.object({ status: z.enum(["offen", "eingereicht", "bestaetigt", "widerrufen"]).optional() });
const ABFRAGE_CURSOR = ["datum", "text", "uuid"] as const;
type AbfrageStatus = NonNullable<z.infer<typeof abfrageListeAbfrage>["status"]>;
/** Fondsübergreifende Liste: zusätzlich Fonds und Seite (Sortierwerte Periodenende, Unternehmen, Abfrage). */
const uebergreifendAbfrage = abfrageListeAbfrage.extend({ fondsId: z.uuid().optional(), stichtag: z.iso.date().optional(), ...seitenFelder(ABFRAGE_CURSOR) });

// Hilfen ----------------------------------------------------------------------------------------------------------

export const TAGE_MS = 86_400_000;
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
/** 256 Bit Zufall als Base64url (43 Zeichen). */
export const neuesToken = () => randomBytes(32).toString("base64url");
const tagDavor = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - TAGE_MS).toISOString().slice(0, 10);
const heuteIso = () => heute();

/** Aktuelle Definition je Schlüssel: die höchste Version, die heute gilt. */
export async function ladeAktuellenKatalog(tx: Tx, stichtag = heuteIso(), rueckwirkend = false): Promise<KennzahlDefinition[]> {
  if (rueckwirkend) {
    const katalog = await ladeKatalogVersionen(tx);
    return [...katalog.values()].flatMap((versionen) => katalogVersionAm(versionen, stichtag) ?? [])
      .sort((a, b) => a.reihenfolge - b.reihenfolge || a.schluessel.localeCompare(b.schluessel));
  }
  const { rows } = await tx.execute<{ id: string }>(sql`
    SELECT DISTINCT ON (schluessel) id FROM kennzahl_definition
    WHERE gueltig_ab <= ${stichtag}::date AND (gueltig_bis IS NULL OR gueltig_bis >= ${stichtag}::date)
    ORDER BY schluessel, katalog_version DESC`);
  if (rows.length === 0) return [];
  return tx.select().from(kennzahlDefinition).where(inArray(kennzahlDefinition.id, rows.map((r) => r.id))).orderBy(asc(kennzahlDefinition.reihenfolge), asc(kennzahlDefinition.schluessel));
}

/** Neueste Version je Schlüssel unabhängig von der Gültigkeit (Anzeige von Bezeichnung und Einheit alter Werte). */
export async function ladeNeueste(tx: Tx, schluessel: string[]): Promise<Map<string, KennzahlDefinition>> {
  if (schluessel.length === 0) return new Map();
  const zeilen = await tx.select().from(kennzahlDefinition).where(inArray(kennzahlDefinition.schluessel, schluessel)).orderBy(asc(kennzahlDefinition.katalogVersion));
  return new Map(zeilen.map((d) => [d.schluessel, d]));
}

const definitionAntwort = (d: KennzahlDefinition) => ({
  id: d.id,
  schluessel: d.schluessel,
  katalogVersion: d.katalogVersion,
  bezeichnungDe: d.bezeichnungDe,
  bezeichnungEn: d.bezeichnungEn,
  einheit: d.einheit,
  typ: d.typ,
  kategorie: d.kategorie,
  periodizitaet: d.periodizitaet,
  aggregation: d.aggregation,
  pflicht: d.pflicht,
  pflichtBedingung: d.pflichtBedingung,
  thresholds: d.thresholds,
  reihenfolge: d.reihenfolge,
  regelwerk: d.regelwerk,
  erlaeuterungDe: d.erlaeuterungDe,
  erlaeuterungEn: d.erlaeuterungEn,
  fachlichGeprueft: d.fachlichGeprueft,
  gueltigAb: d.gueltigAb,
  gueltigBis: d.gueltigBis,
});

async function ladeBeteiligung(tx: Tx, id: string) {
  const [b] = await tx.select().from(beteiligung).where(eq(beteiligung.id, id));
  if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
  return b;
}

async function ladeWertGesperrt(tx: Tx, id: string) {
  const [w] = await tx.select().from(kennzahlWert).where(eq(kennzahlWert.id, id)).for("update");
  if (!w) throw new Fachfehler(404, "metric_value_not_found", "Metric value not found.");
  return w;
}

/**
 * Prüft eine Pflichtbedingung der Definition (Issue #699): nicht zusammen mit fester Pflicht, eine Kennzahl als Bedingung muss im Katalog stehen, eine Zahl sein und eine andere
 * Kennzahl sein. Die kritische Schwelle kann auch erst an der Beteiligung stehen; ohne sie bleibt die Bedingung unerfüllt.
 */
async function pruefePflichtBedingungEingabe(tx: Tx, schluessel: string, pflicht: boolean, bedingung: KennzahlPflichtBedingung | null) {
  if (!bedingung) return null;
  const feld = (meldung: string) => new Fachfehler(400, "invalid_input", "The input is invalid.", { felder: [{ feld: "pflichtBedingung", code: "custom", meldung }] });
  if (pflicht) throw feld("A metric that is always required has no condition.");
  if (bedingung.art === "metric") {
    if (bedingung.schluessel === schluessel) throw feld("A metric cannot depend on itself.");
    const bezug = (await ladeNeueste(tx, [bedingung.schluessel])).get(bedingung.schluessel);
    if (!bezug) throw new Fachfehler(404, "metric_not_found", `The metric "${bedingung.schluessel}" does not exist in the catalog.`, { schluessel: bedingung.schluessel });
    if (!istZahlentyp(bezug.typ)) throw feld("The condition requires a numeric metric with thresholds.");
  }
  return bedingung;
}

const istOffen = (w: { status: string; verworfenAm: Date | null }) => w.status !== "bestaetigt" && w.verworfenAm === null;

/** Gibt Link-Token und Adresse der Formularseite einmalig aus; in der Datenbank steht nur der Hash. */
export function linkAntwort(token: string, ablauf: Date, basis?: string) {
  const pfad = `/external/requests/${token}`;
  return { token, pfad, ablauf: ablauf.toISOString(), ...(basis ? { url: basis + pfad } : {}) };
}

// Katalog, Werte und Anfragen unter /kennzahlen ---------------------------------------------------------------------------

export function kennzahlRouten(db: Db) {
  return new Hono()
    /** Kennzahlenabfragen aller Fonds mit dem Bereich Kennzahlen (Entscheidung 530), neueste Periode zuerst, je Seite höchstens `limit` (Standard 50). */
    .get("/metric-requests", pruefePortfolio("query", uebergreifendAbfrage), async (c) => {
      const { fondsId, stichtag, status, limit = 50, cursor } = c.req.valid("query");
      const daten = await lese(db, (tx) => abfrageListeUebergreifend(tx, c, { fondsId, stichtag, status, limit, nach: cursor ? dekodiereCursor(cursor, ABFRAGE_CURSOR) : null }));
      return c.json(portfolioAnApi(daten), 200);
    })
    /** Katalog: je Kennzahl die heute gültige Version, mit `alle=true` jede Version. */
    .get("/catalog", pruefePortfolio("query", katalogAbfrage), async (c) => {
      const { alle, date } = c.req.valid("query");
      const daten = await lese(db, async (tx) =>
        alle === "true" ? tx.select().from(kennzahlDefinition).orderBy(asc(kennzahlDefinition.reihenfolge), asc(kennzahlDefinition.schluessel), desc(kennzahlDefinition.katalogVersion)) : ladeAktuellenKatalog(tx, date, date !== undefined),
      );
      return c.json(portfolioAnApi({ daten: daten.map(definitionAntwort) }), 200);
    })
    .post("/catalog", pruefePortfolio("json", definitionSchema), async (c) => {
      const e = c.req.valid("json");
      const neu = await schreibe(db, c, async (tx, protokoll) => {
        pruefeSchwellen(e.typ, e.thresholds);
        await pruefePflichtBedingungEingabe(tx, e.schluessel, e.pflicht, e.pflichtBedingung ?? null);
        const [vorhanden] = await tx.select({ id: kennzahlDefinition.id }).from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, e.schluessel)).limit(1);
        if (vorhanden) throw new Fachfehler(409, "metric_exists", "This metric already exists; a change is a new version.", { schluessel: e.schluessel });
        const [zeile] = await tx
          .insert(kennzahlDefinition)
          .values({ ...e, gueltigAb: e.gueltigAb ?? heuteIso(), katalogVersion: 1, erstelltVon: protokoll.akteur })
          .returning();
        await protokoll("anlegen", "kennzahl_definition", zeile!.id, null, zeile);
        return zeile!;
      });
      return c.json(portfolioAnApi(definitionAntwort(neu)), 201);
    })
    /** Neue Version einer Kennzahl: die bisherige endet am Tag vor `gueltigAb`; Werte behalten ihre Version. */
    .post("/catalog/:metricKey/versions", pruefePortfolio("param", schluesselParam), pruefePortfolio("json", versionSchema), async (c) => {
      const { schluessel } = c.req.valid("param");
      const e = c.req.valid("json");
      const neu = await schreibe(db, c, async (tx, protokoll) => {
        const [letzte] = await tx.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, schluessel)).orderBy(desc(kennzahlDefinition.katalogVersion)).limit(1).for("update");
        if (!letzte) throw new Fachfehler(404, "metric_not_found", `The metric "${schluessel}" does not exist in the catalog.`, { schluessel });
        pruefeSchwellen(letzte.typ, e.thresholds);
        const ab = e.gueltigAb ?? heuteIso();
        if (ab <= letzte.gueltigAb) throw new Fachfehler(409, "metric_version_period", "The new version must take effect after the start of the previous one.", { gueltigAbBisher: letzte.gueltigAb });
        const { gueltigAb: _ab, ...felder } = e;
        const [zeile] = await tx
          .insert(kennzahlDefinition)
          .values({
            schluessel,
            katalogVersion: letzte.katalogVersion + 1,
            bezeichnungDe: felder.bezeichnungDe ?? letzte.bezeichnungDe,
            bezeichnungEn: felder.bezeichnungEn ?? letzte.bezeichnungEn,
            einheit: felder.einheit ?? letzte.einheit,
            typ: letzte.typ,
            kategorie: letzte.kategorie,
            periodizitaet: felder.periodizitaet ?? letzte.periodizitaet,
            aggregation: felder.aggregation ?? letzte.aggregation,
            pflicht: felder.pflicht ?? letzte.pflicht,
            pflichtBedingung: await pruefePflichtBedingungEingabe(tx, schluessel, felder.pflicht ?? letzte.pflicht, felder.pflichtBedingung === undefined ? letzte.pflichtBedingung : felder.pflichtBedingung),
            thresholds: felder.thresholds === undefined ? letzte.thresholds : felder.thresholds,
            reihenfolge: felder.reihenfolge ?? letzte.reihenfolge,
            regelwerk: felder.regelwerk !== undefined ? felder.regelwerk : letzte.regelwerk,
            erlaeuterungDe: felder.erlaeuterungDe !== undefined ? felder.erlaeuterungDe : letzte.erlaeuterungDe,
            erlaeuterungEn: felder.erlaeuterungEn !== undefined ? felder.erlaeuterungEn : letzte.erlaeuterungEn,
            fachlichGeprueft: felder.fachlichGeprueft ?? letzte.fachlichGeprueft,
            gueltigAb: ab,
            erstelltVon: protokoll.akteur,
          })
          .returning();
        const bis = tagDavor(ab);
        if (letzte.gueltigBis === null || letzte.gueltigBis > bis) {
          const [alt] = await tx.update(kennzahlDefinition).set({ gueltigBis: bis }).where(eq(kennzahlDefinition.id, letzte.id)).returning();
          await protokoll("begrenzen", "kennzahl_definition", letzte.id, letzte, alt);
        }
        await protokoll("anlegen", "kennzahl_definition", zeile!.id, null, zeile);
        return zeile!;
      });
      return c.json(portfolioAnApi(definitionAntwort(neu)), 201);
    })
    /** Nimmt eine Kennzahl außer Kraft (gilt ab heute nicht mehr, frühestens nach ihrem ersten Gültigkeitstag); Version und Werte bleiben erhalten. */
    .delete("/catalog/:metricKey", pruefePortfolio("param", schluesselParam), async (c) => {
      const { schluessel } = c.req.valid("param");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const [letzte] = await tx.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.schluessel, schluessel)).orderBy(desc(kennzahlDefinition.katalogVersion)).limit(1).for("update");
        if (!letzte) throw new Fachfehler(404, "metric_not_found", `The metric "${schluessel}" does not exist in the catalog.`, { schluessel });
        const gestern = tagDavor(heuteIso());
        if (letzte.gueltigBis !== null && letzte.gueltigBis <= gestern) throw new Fachfehler(409, "metric_already_retired", "The metric is already retired.");
        const bis = letzte.gueltigAb > gestern ? letzte.gueltigAb : gestern;
        const [zeile] = await tx.update(kennzahlDefinition).set({ gueltigBis: bis }).where(eq(kennzahlDefinition.id, letzte.id)).returning();
        await protokoll("ausser_kraft", "kennzahl_definition", letzte.id, letzte, zeile);
        return zeile!;
      });
      return c.json(portfolioAnApi(definitionAntwort(nachher)), 200);
    })

    /** Ändert einen offenen Wert eigener Eingabe (Wert, Kommentar). Bestätigte Werte ändern sich nie; eine Korrektur ist ein neuer Wert. */
    .patch("/values/:id", pruefePortfolio("param", idParam), pruefePortfolio("json", wertAenderung.refine((w) => w.wert !== undefined || w.kommentar !== undefined || w.geschaetzt !== undefined || w.quellenangabe !== undefined || w.confirm === true, { message: "At least one field must be provided" })), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const w = await ladeWertGesperrt(tx, id);
        if (w.budgetFassungId) throw new Fachfehler(409, "budget_review_required", "Review this value as part of its budget version.");
        if (w.status === "bestaetigt") throw new Fachfehler(409, "metric_value_confirmed", "A confirmed value cannot be changed; a correction is a new value.");
        if (w.verworfenAm !== null) throw new Fachfehler(409, "metric_value_rejected", "The value has been rejected.");
        if (w.quelle !== "intern") throw new Fachfehler(409, "metric_value_foreign", "Values from the metric request cannot be changed; a correction is a new value.");
        pruefeMcpStand(portfolioAnApi(w));
        const [d] = await tx.select().from(kennzahlDefinition).where(eq(kennzahlDefinition.id, w.definitionId));
        const set: Partial<typeof kennzahlWert.$inferInsert> = {};
        if (e.wert !== undefined) set.wert = kanonischerWert(d!.typ, e.wert);
        if (e.kommentar !== undefined) set.kommentar = e.kommentar;
        if (e.geschaetzt !== undefined) set.geschaetzt = e.geschaetzt;
        if (e.quellenangabe !== undefined) set.quellenangabe = e.quellenangabe;
        const [zeile] = await tx.update(kennzahlWert).set(set).where(eq(kennzahlWert.id, id)).returning();
        await protokoll("aendern", "kennzahl_wert", id, w, zeile);
        if (e.confirm) return (await bestaetigeKennzahlWerte(tx, protokoll, [zeile!]))[0]!;
        return zeile!;
      });
      return c.json(portfolioAnApi(nachher), 200);
    })
    /** Bestätigt einen Wert (Bearbeiter, kein Vier-Augen-Prinzip). Werte aus der Abfrage müssen zuvor eingereicht sein. */
    .post("/values/:id/confirm", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const w = await ladeWertGesperrt(tx, id);
        if (w.budgetFassungId) throw new Fachfehler(409, "budget_review_required", "Review this value as part of its budget version.");
        const [zeile] = await bestaetigeKennzahlWerte(tx, protokoll, [w]);
        if (w.abfrageId) await schliesseAbfrageAb(tx, protokoll, w.abfrageId);
        return zeile;
      });
      return c.json(portfolioAnApi(nachher), 200);
    })
    .post("/values/:id/discard", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const w = await ladeWertGesperrt(tx, id);
        if (w.budgetFassungId) throw new Fachfehler(409, "budget_review_required", "Review this value as part of its budget version.");
        if (w.status === "bestaetigt") throw new Fachfehler(409, "metric_value_confirmed", "A confirmed value cannot be rejected.");
        if (w.verworfenAm !== null) throw new Fachfehler(409, "metric_value_rejected", "The value has already been rejected.");
        const [zeile] = await tx.update(kennzahlWert).set({ verworfenAm: new Date(), verworfenVon: protokoll.akteur }).where(eq(kennzahlWert.id, id)).returning();
        if (w.quelle === "import") {
          await tx.update(providerSuggestion).set({ status: "pending", reviewedAt: null, reviewedBy: null, metricValueId: null })
            .where(and(eq(providerSuggestion.metricValueId, id), eq(providerSuggestion.current, true), eq(providerSuggestion.status, "accepted")));
        }
        await protokoll("verwerfen", "kennzahl_wert", id, w, zeile);
        return zeile!;
      });
      return c.json(portfolioAnApi(nachher), 200);
    })

    /** Eine Anfrage mit Werten zur Prüfung (ohne Token). */
    .get("/metric-requests/:id", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const daten = await lese(db, async (tx) => {
        const [a] = await tx.select().from(kennzahlAbfrage).where(eq(kennzahlAbfrage.id, id));
        if (!a) return null;
        const [b] = await tx.select({ organisation: organisation.name, beteiligungId: beteiligung.id }).from(beteiligung).innerJoin(organisation, eq(organisation.id, beteiligung.organisationId)).where(eq(beteiligung.id, a.beteiligungId));
        const positionen = await ladeAbfragePositionen(tx, a);
        const werte = await tx.select().from(kennzahlWert).where(and(eq(kennzahlWert.abfrageId, id), isNull(kennzahlWert.verworfenAm)));
        // Dieselbe Pflichtregel wie beim Einreichen: der Prüfdialog nennt, warum ein Feld verlangt war (Issue #583).
        const regel = await pflichtRegel(tx, a, positionen, werte);
        return {
          abfrage: ohneToken(a), organisation: b!.organisation,
          kennzahlen: positionen.map((p) => ({
            ...definitionAntwort(p.d), schluessel: p.schluessel, monat: p.monat, periodeEnde: p.periodeEnde,
            wert: werte.find((w) => w.definitionId === p.d.id && w.periodeBeginn === p.periodeBeginn) ?? null,
            bedingtePflicht: regel.bedingt(p),
          })),
        };
      });
      if (!daten) return fehlerAntwort(c, 404, "metric_request_not_found", "Request not found.");
      return c.json(portfolioAnApi(daten), 200);
    })
    /** Zieht die Anfrage zurück: der Link gilt nicht mehr, offene Entwürfe der Anfrage werden verworfen. Nur solange nichts eingereicht ist. */
    .post("/metric-requests/:id/revoke", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const a = await ladeAbfrageGesperrt(tx, id);
        if (a.status !== "offen") throw new Fachfehler(409, "metric_request_status_invalid", "Only an open request can be revoked.", { status: a.status });
        const [zeile] = await tx.update(kennzahlAbfrage).set({ status: "widerrufen", widerrufenAm: new Date(), widerrufenVon: protokoll.akteur }).where(eq(kennzahlAbfrage.id, id)).returning();
        await tx.update(kennzahlWert).set({ verworfenAm: new Date(), verworfenVon: protokoll.akteur }).where(and(eq(kennzahlWert.abfrageId, id), isNull(kennzahlWert.verworfenAm), ne(kennzahlWert.status, "bestaetigt")));
        await protokoll("widerrufen", "kennzahl_abfrage", id, ohneToken(a), ohneToken(zeile!));
        return zeile!;
      });
      return c.json(portfolioAnApi(ohneToken(nachher)), 200);
    })
    /** Neuer Link: das bisherige Token ist sofort ungültig (je Anfrage gilt genau eines). Nur für offene Anfragen. */
    .post("/metric-requests/:id/renew-link", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const token = neuesToken();
      const ablauf = new Date(Date.now() + 30 * TAGE_MS);
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const a = await ladeAbfrageGesperrt(tx, id);
        if (a.status !== "offen") throw new Fachfehler(409, "metric_request_status_invalid", "Only an open request can get a new link.", { status: a.status });
        const [zeile] = await tx.update(kennzahlAbfrage).set({ tokenHash: tokenHash(token), tokenAblauf: ablauf, tokenErzeugtAm: new Date(), mailPersonId: null }).where(eq(kennzahlAbfrage.id, id)).returning();
        await protokoll("neuer_link", "kennzahl_abfrage", id, ohneToken(a), ohneToken(zeile!));
        return zeile!;
      });
      einmaligeAntwort(c);
      return c.json(portfolioAnApi({ abfrage: ohneToken(nachher), link: linkAntwort(token, ablauf, c.get("mail")?.appBasis) }), 200);
    })
    /**
     * Link per Mail senden (Etappe 17). Das Token ist nach dem Anlegen nicht mehr lesbar (nur der Hash steht in der Datenbank); darum erzeugt
     * dieser Weg wie `neuer-link` einen neuen Link, der bisherige ist sofort ungültig. Der Link steht zusätzlich in der Antwort (kopierbar).
     */
    .post("/metric-requests/:id/send-email", pruefePortfolio("param", idParam), pruefePortfolio("json", perMailSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { personId } = c.req.valid("json");
      const token = neuesToken();
      const ablauf = new Date(Date.now() + 30 * TAGE_MS);
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const a = await ladeAbfrageGesperrt(tx, id);
        if (a.status !== "offen") throw new Fachfehler(409, "metric_request_status_invalid", "Only an open request can get a new link.", { status: a.status });
        await sendeKennzahlLink(tx, protokoll, c.get("mail"), {
          art: a.art, abfrageId: id, beteiligungId: a.beteiligungId, personId, sprache: a.sprache === "en" ? "en" : "de", linkPfad: linkAntwort(token, ablauf).pfad,
          periodeBeginn: a.periodeBeginn, periodeEnde: a.periodeEnde, faelligAm: a.faelligAm, hinweis: a.hinweis,
        });
        const [zeile] = await tx.update(kennzahlAbfrage).set({ tokenHash: tokenHash(token), tokenAblauf: ablauf, tokenErzeugtAm: new Date(), mailPersonId: personId }).where(eq(kennzahlAbfrage.id, id)).returning();
        await protokoll("neuer_link", "kennzahl_abfrage", id, ohneToken(a), ohneToken(zeile!));
        return zeile!;
      });
      einmaligeAntwort(c);
      return c.json(portfolioAnApi({ abfrage: ohneToken(nachher), link: linkAntwort(token, ablauf, c.get("mail")?.appBasis) }), 200);
    })
    /** Bestätigt alle eingereichten Werte der Anfrage. */
    .post("/metric-requests/:id/confirm", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, (tx, protokoll) => bestaetigeAbfrage(tx, protokoll, id));
      return c.json(portfolioAnApi(ohneToken(nachher)), 200);
    });
}

/** Bestätigt die eingereichten Werte einer Anfrage und schließt sie ab (Einzelaktion und Sammelaktion auf Quartal nutzen dieselbe Regel). */
export async function bestaetigeAbfrage(tx: Tx, protokoll: Protokollant, id: string) {
  const a = await ladeAbfrageGesperrt(tx, id);
  if (a.status !== "eingereicht") throw new Fachfehler(409, "metric_request_status_invalid", "Only a submitted request can be confirmed.", { status: a.status });
  const werte = await tx.select().from(kennzahlWert).where(and(eq(kennzahlWert.abfrageId, id), eq(kennzahlWert.status, "eingereicht"), isNull(kennzahlWert.verworfenAm))).for("update");
  await bestaetigeKennzahlWerte(tx, protokoll, werte);
  return (await schliesseAbfrageAb(tx, protokoll, id)) ?? a;
}

async function ladeAbfrageGesperrt(tx: Tx, id: string) {
  const [a] = await tx.select().from(kennzahlAbfrage).where(eq(kennzahlAbfrage.id, id)).for("update");
  if (!a) throw new Fachfehler(404, "metric_request_not_found", "Request not found.");
  return a;
}

type Protokoll = Parameters<Parameters<typeof schreibe>[2]>[1];

/** Sind alle Werte einer eingereichten Anfrage bestätigt oder verworfen und mindestens einer bestätigt, gilt die Anfrage als bestätigt. */
async function schliesseAbfrageAb(tx: Tx, protokoll: Protokoll, abfrageId: string) {
  const a = await ladeAbfrageGesperrt(tx, abfrageId);
  if (a.status !== "eingereicht") return null;
  const werte = await tx.select({ status: kennzahlWert.status, verworfenAm: kennzahlWert.verworfenAm }).from(kennzahlWert).where(eq(kennzahlWert.abfrageId, abfrageId));
  if (werte.some(istOffen) || !werte.some((w) => w.status === "bestaetigt")) return null;
  const [zeile] = await tx.update(kennzahlAbfrage).set({ status: "bestaetigt", bestaetigtAm: new Date() }).where(eq(kennzahlAbfrage.id, abfrageId)).returning();
  await protokoll("bestaetigen", "kennzahl_abfrage", abfrageId, ohneToken(a), ohneToken(zeile!));
  return zeile!;
}

// Unter /beteiligungen/:id --------------------------------------------------------------------------------------------------

export function beteiligungKennzahlRouten(db: Db) {
  return new Hono()
    /**
     * Zeitreihen der Kennzahlen im Zeitraum `von` bis `bis` (Standard: die letzten zwei Jahre): je Kennzahl und Zeitraum Ist, Plan und Forecast
     * (nur bestätigte Werte, die zuletzt bestätigte zählt) und die Abweichung Ist gegen Plan mit Rechenweg. `stand` begrenzt auf Bestätigungen bis
     * dahin. Dazu die offenen Werte (Entwurf, eingereicht) zur Prüfung.
     */
    .get("/metrics", pruefePortfolio("param", idParam, { query: reiheAbfrage }), pruefePortfolio("query", reiheAbfrage), async (c) => {
      const { id } = c.req.valid("param");
      const { von, bis, szenario, stand, granularity } = c.req.valid("query");
      const stufe = granularity && { month: "monat", quarter: "quartal", year: "jahr" }[granularity] as KpiPeriodenart | undefined;
      const bisTag = bis ?? heuteIso();
      const vonTag = von ?? `${Number(bisTag.slice(0, 4)) - 2}-01-01`;
      if (vonTag > bisTag) return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "von", code: "custom", meldung: "von is after bis" }]);
      const daten = await lese(db, async (tx) => {
        const b = await ladeBeteiligung(tx, id);
        const ausgewaehlt = (await ladeKennzahlAuswahl(tx, b.fondsId, id)).fuer(id);
        const imZeitraum = and(gte(kennzahlWert.periodeBeginn, vonTag), lte(kennzahlWert.periodeEnde, bisTag));
        const schwellen = new Map((await tx.select().from(beteiligungKennzahlSchwellen)
          .where(eq(beteiligungKennzahlSchwellen.beteiligungId, id))).map((z) => [z.schluessel, z.thresholds]));
        const aktuell = new Map((await ladeAktuellenKatalog(tx)).map((d) => [d.schluessel, d]));
        const zeilen = await tx
          .select({ w: kennzahlWert, schluessel: kennzahlDefinition.schluessel, einheit: kennzahlDefinition.einheit })
          .from(kennzahlWert)
          .innerJoin(kennzahlDefinition, eq(kennzahlDefinition.id, kennzahlWert.definitionId))
          .where(and(eq(kennzahlWert.beteiligungId, id), granularity ? or(imZeitraum, ne(kennzahlWert.status, "bestaetigt")) : imZeitraum, isNull(kennzahlWert.verworfenAm)));
        const alsZeile = (z: (typeof zeilen)[number]): KpiZeile & { w: typeof kennzahlWert.$inferSelect; einheit: string } => ({
          id: z.w.id,
          schluessel: z.schluessel,
          periodeBeginn: z.w.periodeBeginn,
          periodeEnde: z.w.periodeEnde,
          szenario: z.w.szenario,
          wert: z.w.wert,
          status: z.w.status,
          bestaetigtAm: z.w.bestaetigtAm,
          folge: z.w.folge,
          w: z.w,
          einheit: z.einheit,
        });
        const alle = zeilen.map(alsZeile);
        const geltend = [...geltendeWerte(alle, stand).values()];
        const schluessel = [...new Set([...geltend.map((g) => g.schluessel), ...alle.filter((z) => z.status !== "bestaetigt").map((z) => z.schluessel), ...ausgewaehlt])];
        const definitionen = await ladeNeueste(tx, schluessel);
        const jeKennzahl = new Map<string, typeof geltend>();
        for (const w of geltend) {
          const werte = jeKennzahl.get(w.schluessel) ?? [];
          werte.push(w);
          jeKennzahl.set(w.schluessel, werte);
        }
        const reihen = schluessel
          .map((s) => definitionen.get(s))
          .filter((d): d is KennzahlDefinition => d !== undefined)
          .sort((a, x) => a.reihenfolge - x.reihenfolge || a.schluessel.localeCompare(x.schluessel))
          .map((d) => {
            const meine = jeKennzahl.get(d.schluessel) ?? [];
            const katalogDefinition = aktuell.get(d.schluessel) ?? d;
            const katalogRegel = katalogDefinition.thresholds;
            const eigeneRegel = schwellen.get(d.schluessel);
            const regel = eigeneRegel === undefined ? katalogRegel : eigeneRegel;
            const wertAntwort = (g: (typeof meine)[number]) => ({ id: g.id, wert: g.wert, quelle: g.w.quelle, bestaetigtAm: g.bestaetigtAm, kommentar: g.w.kommentar, geschaetzt: g.w.geschaetzt, quellenangabe: g.w.quellenangabe, anzahl: 1 });
            const abweichung = (ist: string | undefined, plan: string | undefined) => {
              const abw = ist !== undefined && plan !== undefined && (!szenario || szenario === "ist") ? kpiAbweichung(d.typ as KpiTyp, ist, plan) : null;
              return abw?.wert ? { absolut: abw.wert.absolut.toString(), prozent: abw.wert.prozent === null ? null : abw.wert.prozent.toFixed(2), schritte: abw.schritte } : null;
            };
            const nachZeitraum = new Map<string, typeof meine>();
            for (const g of meine) {
              const k = `${g.periodeBeginn}|${g.periodeEnde}`;
              nachZeitraum.set(k, [...(nachZeitraum.get(k) ?? []), g]);
            }
            const punkte = stufe
              ? verdichteZeitreihe(meine, stufe, d.typ, (aktuell.get(d.schluessel) ?? d).aggregation, vonTag, bisTag)
                .filter((p) => !szenario || p[szenario])
                .map((p) => {
                  const feld = (sz: "ist" | "plan" | "forecast") => {
                    const w = p[sz];
                    if (!w || (szenario && szenario !== sz)) return null;
                    return w.direkt ? wertAntwort(w.direkt) : { id: null, wert: w.wert, quelle: null, bestaetigtAm: null, kommentar: null, geschaetzt: false, quellenangabe: null, anzahl: w.anzahl };
                  };
                  return {
                    periodeBeginn: p.periodeBeginn, periodeEnde: p.periodeEnde,
                    ist: feld("ist"), plan: feld("plan"), forecast: feld("forecast"),
                    abweichung: abweichung(p.ist?.wert, p.plan?.wert),
                    thresholdStatus: schwellenStatus(regel, p.ist?.wert ?? null, stufe, katalogDefinition.periodizitaet),
                  };
                })
              : [...nachZeitraum.entries()]
              .filter(([, gruppe]) => !szenario || gruppe.some((g) => g.szenario === szenario))
              .sort(([a], [x]) => a.localeCompare(x))
              .map(([, gruppe]) => {
                // Mit `szenario` zeigt die Antwort nur dieses; die Abweichung Ist gegen Plan bleibt bei `ist` (sie braucht den Plan) und entfällt sonst.
                const wertVon = (sz: string) => {
                  if (szenario && szenario !== sz) return null;
                  const g = gruppe.find((x) => x.szenario === sz);
                  return g ? wertAntwort(g) : null;
                };
                const ist = gruppe.find((x) => x.szenario === "ist");
                const plan = gruppe.find((x) => x.szenario === "plan");
                return {
                  periodeBeginn: gruppe[0]!.periodeBeginn,
                  periodeEnde: gruppe[0]!.periodeEnde,
                  ist: wertVon("ist"),
                  plan: wertVon("plan"),
                  forecast: wertVon("forecast"),
                  abweichung: abweichung(ist?.wert, plan?.wert),
                  thresholdStatus: schwellenStatus(regel, ist?.wert ?? null, kpiPeriodenart(gruppe[0]!.periodeBeginn, gruppe[0]!.periodeEnde), katalogDefinition.periodizitaet),
                };
              });
            // Verdichtung über alle Ist-Werte gleicher Zeitraumlänge im Bereich (z. B. Quartale zur Jahressumme) nur bei Zahlenkennzahlen.
            // Nur Zeiträume der feinsten vorhandenen Länge (Quartalswerte und ein Jahreswert, der sie überdeckt, zählen nicht doppelt).
            const istAlle = meine.filter((g) => g.szenario === "ist");
            const feinste = istAlle.map((g) => kpiPeriodenart(g.periodeBeginn, g.periodeEnde)).sort((a, b) => ({ monat: 0, quartal: 1, jahr: 2 })[a ?? "jahr"] - ({ monat: 0, quartal: 1, jahr: 2 })[b ?? "jahr"])[0];
            const istWerte = istAlle.filter((g) => kpiPeriodenart(g.periodeBeginn, g.periodeEnde) === feinste);
            const zuVerdichten = stufe ? punkte.flatMap((p) => p.ist ? [{ periodeBeginn: p.periodeBeginn, wert: p.ist.wert }] : []) : istWerte;
            const verdichtung = d.typ === "betrag" || d.typ === "zahl" || d.typ === "prozent"
              ? kpiVerdichte((aktuell.get(d.schluessel) ?? d).aggregation, zuVerdichten) : null;
            return {
              ...definitionAntwort(aktuell.get(d.schluessel) ?? d),
              angefordert: ausgewaehlt.includes(d.schluessel),
              thresholds: katalogRegel,
              thresholdOverride: eigeneRegel === undefined ? null : { configuration: eigeneRegel },
              punkte,
              verdichtung: verdichtung?.wert ? { wert: verdichtung.wert.toString(), schritte: verdichtung.schritte, zeitraeume: zuVerdichten.length } : null,
            };
          });
        const offenDefs = await ladeNeueste(tx, [...new Set(alle.filter((z) => z.status !== "bestaetigt").map((z) => z.schluessel))]);
        const offen = alle
          .filter((z) => z.status !== "bestaetigt" && !z.w.budgetFassungId)
          .map((z) => ({ ...z.w, schluessel: z.schluessel, bezeichnungDe: offenDefs.get(z.schluessel)?.bezeichnungDe ?? z.schluessel, bezeichnungEn: offenDefs.get(z.schluessel)?.bezeichnungEn ?? z.schluessel, typ: offenDefs.get(z.schluessel)?.typ ?? "text" }))
          .sort((a, x) => a.periodeBeginn.localeCompare(x.periodeBeginn) || a.schluessel.localeCompare(x.schluessel));
        // Runway heute und im Vorquartal (Vergleichsmarke im Bullet Graph der Oberfläche).
        const runway = berechnePortfolioRunwayMitVorquartal(geltend.filter((w) => w.szenario === "ist"));
        // Schwellen der Runway-Warnung des Fonds (Issue #682); die Oberfläche braucht dafür kein Recht an den Fondsstammdaten.
        const [schwelle] = await tx.select({ warnungMonate: fonds.runwayWarnungMonate, kritischMonate: fonds.runwayKritischMonate }).from(fonds).where(eq(fonds.id, b.fondsId));
        return {
          beteiligungId: id, fondsId: b.fondsId, von: vonTag, bis: bisTag, stand: stand ?? null, kennzahlen: reihen, offen,
          runway: runway.aktuell, runwayVorquartal: runway.vorquartal, runwaySchwellen: schwelle ?? { warnungMonate: 12, kritischMonate: 6 },
        };
      });
      return c.json(portfolioAnApi(daten), 200);
    })
    .put("/metrics/thresholds/:metricKey", pruefePortfolio("param", idParam.merge(schluesselParam)), pruefe("json", z.object({
      override: z.object({ configuration: schwellenSchema.nullable() }).nullable(),
    })), async (c) => {
      const { id, schluessel } = c.req.valid("param");
      const { override } = c.req.valid("json");
      await schreibe(db, c, async (tx, protokoll) => {
        await tx.select({ id: beteiligung.id }).from(beteiligung).where(eq(beteiligung.id, id)).for("update");
        await ladeBeteiligung(tx, id);
        const bedingung = and(eq(beteiligungKennzahlSchwellen.beteiligungId, id), eq(beteiligungKennzahlSchwellen.schluessel, schluessel));
        const [vorher] = await tx.select().from(beteiligungKennzahlSchwellen).where(bedingung);
        if (override) {
          const definition = (await ladeNeueste(tx, [schluessel])).get(schluessel);
          if (!definition) throw new Fachfehler(404, "metric_not_found", "The metric does not exist in the catalog.");
          pruefeSchwellen(definition.typ, override.configuration);
          await tx.insert(beteiligungKennzahlSchwellen).values({ beteiligungId: id, schluessel, thresholds: override.configuration })
            .onConflictDoUpdate({ target: [beteiligungKennzahlSchwellen.beteiligungId, beteiligungKennzahlSchwellen.schluessel], set: { thresholds: override.configuration } });
        } else {
          await tx.delete(beteiligungKennzahlSchwellen).where(bedingung);
        }
        await protokoll("aendern", "beteiligung_kennzahl_schwellen", id, vorher, { schluessel, override });
      });
      return c.json({ override }, 200);
    })
    .get("/metrics/selection", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const auswahl = await lese(db, async (tx) => {
        const b = await ladeBeteiligung(tx, id);
        const { standard, abweichungen } = await ladeKennzahlAuswahl(tx, b.fondsId, id);
        return { standard, overrides: [...(abweichungen.get(id) ?? [])].map(([key, included]) => ({ key, included })) };
      });
      return c.json(auswahl, 200);
    })
    .put("/metrics/selection", pruefePortfolio("param", idParam), pruefe("json", beteiligungAuswahlSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { overrides } = c.req.valid("json");
      if (new Set(overrides.map((z) => z.key)).size !== overrides.length) {
        return fehlerAntwort(c, 400, "invalid_input", "Metric overrides must be unique.");
      }
      await schreibe(db, c, async (tx, protokoll) => {
        const [b] = await tx.select().from(beteiligung).where(eq(beteiligung.id, id)).for("update");
        if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
        const { abweichungen } = await ladeKennzahlAuswahl(tx, b.fondsId, id);
        const vorher = abweichungen.get(id);
        const katalog = new Set((await ladeAktuellenKatalog(tx)).map((d) => d.schluessel));
        if (overrides.some((z) => !katalog.has(z.key) && vorher?.get(z.key) !== z.included)) {
          throw new Fachfehler(404, "metric_not_found", "A metric does not exist in the current catalog.");
        }
        await tx.delete(beteiligungKennzahlAuswahl).where(eq(beteiligungKennzahlAuswahl.beteiligungId, id));
        if (overrides.length) {
          await tx.insert(beteiligungKennzahlAuswahl).values(overrides.map((z) => ({ beteiligungId: id, schluessel: z.key, angefordert: z.included })));
        }
        await protokoll("aendern", "beteiligung_kennzahl_auswahl", id, [...(vorher ?? [])], overrides);
      });
      return c.json({ overrides }, 200);
    })
    /** Legt einen Wert als Entwurf an. Eine Korrektur eines bestätigten Wertes ist ein neuer Wert für denselben Zeitraum. */
    .post("/metrics/values", pruefePortfolio("param", idParam), pruefePortfolio("json", neuerWertSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const neu = await schreibe(db, c, async (tx, protokoll) => {
        await ladeBeteiligung(tx, id);
        const { zeile } = await legeKennzahlEntwurfAn(tx, protokoll, id, e);
        if (e.confirm) return (await bestaetigeKennzahlWerte(tx, protokoll, [zeile!]))[0]!;
        return zeile!;
      });
      return c.json(portfolioAnApi(neu), 201);
    })
    .get("/metrics/metric-requests", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const daten = await lese(db, async (tx) => {
        await ladeBeteiligung(tx, id);
        return abfrageListe(tx, eq(kennzahlAbfrage.beteiligungId, id));
      });
      return c.json(portfolioAnApi({ daten }), 200);
    })
    .get("/metrics/request-schedule", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const { schedule, defaultDueDays } = await lese(db, async (tx) => {
        const [plan] = await tx.select().from(kennzahlAbfragePlan).where(eq(kennzahlAbfragePlan.beteiligungId, id));
        // Vorgabe für einen neuen Plan: die Datenfrist des Fonds (Issue #683), sonst 14 Tage nach Periodenende.
        const [f] = await tx.select({ fristen: fonds.quartalsfristen }).from(beteiligung).innerJoin(fonds, eq(fonds.id, beteiligung.fondsId)).where(eq(beteiligung.id, id));
        return { schedule: plan ? await planAnApi(tx, plan) : null, defaultDueDays: f?.fristen?.datenTage ?? 14 };
      });
      return c.json({ schedule, defaultDueDays }, 200);
    })
    .put("/metrics/request-schedule", pruefePortfolio("param", idParam), pruefe("json", planSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const plan = await schreibe(db, c, async (tx, protokoll) => {
        await ladeBeteiligung(tx, id);
        await tx.select({ id: beteiligung.id }).from(beteiligung).where(eq(beteiligung.id, id)).for("update");
        const [vorher] = await tx.select().from(kennzahlAbfragePlan).where(eq(kennzahlAbfragePlan.beteiligungId, id));
        if (e.active && !await kennzahlEmpfaenger(tx, id, e.recipientId)) {
          throw new Fachfehler(400, "mail_recipient_invalid", "The person does not belong to the company or has no valid email address.");
        }
        // Beim Abschalten den bisherigen Empfänger behalten, auch falls sein Kontakt nicht mehr verfügbar ist.
        const einstellung = {
          periodizitaet: e.period, personId: e.active ? e.recipientId : vorher?.personId ?? null,
          faelligTage: e.dueDays, sprache: e.language, aktiv: e.active,
          letztePeriodeEnde: vorher?.periodizitaet === e.period ? vorher.letztePeriodeEnde : null,
        };
        const [neu] = await tx.insert(kennzahlAbfragePlan).values({ beteiligungId: id, ...einstellung })
          .onConflictDoUpdate({ target: kennzahlAbfragePlan.beteiligungId, set: einstellung }).returning();
        await protokoll("aendern", "kennzahl_abfrage_plan", id, vorher, neu);
        return planAnApi(tx, neu!);
      });
      return c.json({ schedule: plan }, 200);
    })
    /** Legt eine Anfrage an das Unternehmen an und gibt den Link einmalig aus (nur der Hash wird gespeichert). */
    .post("/metrics/metric-requests", pruefePortfolio("param", idParam), pruefePortfolio("json", neueAbfrageSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const token = neuesToken();
      const ablauf = new Date(Date.now() + e.gueltigTage * TAGE_MS);
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        if (e.faelligAm < heuteIso()) throw new Fachfehler(400, "metric_request_due_date_past", "The due date is in the past.");
        return legeKennzahlAbfrageAn(tx, protokoll, id, e, token, ablauf, c.get("mail"));
      });
      einmaligeAntwort(c);
      return c.json(portfolioAnApi({ abfrage: ohneToken(ergebnis), link: linkAntwort(token, ablauf, c.get("mail")?.appBasis) }), 201);
    });
}

export async function legeKennzahlAbfrageAn(
  tx: Tx, protokoll: Protokoll, id: string, e: Omit<z.infer<typeof neueAbfrageSchema>, "gueltigTage">,
  token: string, ablauf: Date, mail: MailKontext | undefined,
) {
  const b = await ladeBeteiligung(tx, id);
  const art = pruefeZeitraum(e.periodeBeginn, e.periodeEnde);
  const auswahl = await ladeKennzahlAuswahl(tx, b.fondsId, id);
  let schluessel = e.schluessel;
  if (!schluessel) {
    const ausgewaehlt = auswahl.fuer(id);
    const katalog = await ladeKatalogVersionen(tx, ausgewaehlt);
    schluessel = ausgewaehlt.filter((s) => {
      const d = katalogVersionAm(katalog.get(s), e.periodeEnde);
      return d && kpiZeitraumPasst(art, d.periodizitaet);
    });
  }
  if (schluessel.length === 0) throw new Fachfehler(400, "metric_request_without_metrics", "There is no selected metric to request for this period.");
  if (new Set(schluessel).size !== schluessel.length) throw new Fachfehler(400, "invalid_input", "The input is invalid.", { felder: [{ feld: "metricKeys", code: "custom", meldung: "Duplicate entries" }] });
  const runway = art === "quartal" && schluessel.includes(MITTELABFLUSS) && auswahl.standard.includes(MITTELABFLUSS);
  if (runway && !schluessel.includes(KONTOSTAND)) schluessel = [...schluessel, KONTOSTAND];
  // Kennzahlen mit Pflichtbedingung kommen ohne Auswahl dazu (Issue #699): wenn die Bedingung mit den bestätigten Werten schon erfüllt ist, oder wenn ihr Bezug
  // (die Kennzahl der Bedingung, beim Runway die Monatswerte) in dieser Abfrage steht und sie beim Ausfüllen eintreten kann. Pflicht ist das Feld nur bei erfüllter Bedingung.
  const bedingtAufgenommen: { schluessel: string; grund: PflichtGrund | null }[] = [];
  const mitBedingung = await tx.selectDistinct({ schluessel: kennzahlDefinition.schluessel }).from(kennzahlDefinition).where(isNotNull(kennzahlDefinition.pflichtBedingung));
  for (const versionen of (await ladeKatalogVersionen(tx, mitBedingung.map((x) => x.schluessel))).values()) {
    const d = katalogVersionAm(versionen, e.periodeEnde);
    if (!d?.pflichtBedingung || d.pflicht || schluessel.includes(d.schluessel) || !kpiZeitraumPasst(art, d.periodizitaet)) continue;
    const bezugInAbfrage = d.pflichtBedingung.art === "runway" ? runway : schluessel.includes(d.pflichtBedingung.schluessel);
    const grund = await pruefePflichtBedingung(tx, { beteiligungId: id, periodeEnde: e.periodeEnde }, d.pflichtBedingung, null);
    if (!grund && !bezugInAbfrage) continue;
    bedingtAufgenommen.push({ schluessel: d.schluessel, grund });
  }
  schluessel = [...schluessel, ...bedingtAufgenommen.map((x) => x.schluessel)];
  const definitionen: { definitionId: string; monatImQuartal: number }[] = [];
  for (const s of schluessel) {
    if (runway && s === MITTELABFLUSS) {
      for (const monat of [1, 2, 3]) {
        const periode = monatImQuartal(e.periodeBeginn, monat);
        const definition = await geltendeDefinition(tx, s, periode.ende);
        pruefeZeitraum(periode.beginn, periode.ende, definition);
        definitionen.push({ definitionId: definition.id, monatImQuartal: monat });
      }
      continue;
    }
    const d = await geltendeDefinition(tx, s, e.periodeEnde);
    pruefeZeitraum(e.periodeBeginn, e.periodeEnde, d);
    definitionen.push({ definitionId: d.id, monatImQuartal: 0 });
  }
  const [vorhanden] = await tx
    .select({ id: kennzahlAbfrage.id })
    .from(kennzahlAbfrage)
    .where(and(eq(kennzahlAbfrage.beteiligungId, id), eq(kennzahlAbfrage.art, "kennzahlen"), eq(kennzahlAbfrage.periodeBeginn, e.periodeBeginn), eq(kennzahlAbfrage.periodeEnde, e.periodeEnde), inArray(kennzahlAbfrage.status, ["offen", "eingereicht"])));
  if (vorhanden) throw new Fachfehler(409, "metric_request_exists", "There is already an active request for this period.", { abfrageId: vorhanden.id });
  const [zeile] = await tx
    .insert(kennzahlAbfrage)
    .values({ beteiligungId: id, periodeBeginn: e.periodeBeginn, periodeEnde: e.periodeEnde, faelligAm: e.faelligAm, sprache: e.sprache, hinweis: e.hinweis ?? null, tokenHash: tokenHash(token), tokenAblauf: ablauf, erstelltVon: protokoll.akteur })
    .returning();
  await tx.insert(kennzahlAbfragePosition).values(definitionen.map((position) => ({ abfrageId: zeile!.id, ...position })));
  if (e.empfaengerPersonId) {
    await sendeKennzahlLink(tx, protokoll, mail, {
      abfrageId: zeile!.id, beteiligungId: id, personId: e.empfaengerPersonId, sprache: e.sprache, linkPfad: linkAntwort(token, ablauf).pfad,
      periodeBeginn: e.periodeBeginn, periodeEnde: e.periodeEnde, faelligAm: e.faelligAm, hinweis: e.hinweis ?? null,
    });
    await tx.update(kennzahlAbfrage).set({ mailPersonId: e.empfaengerPersonId }).where(eq(kennzahlAbfrage.id, zeile!.id));
    zeile!.mailPersonId = e.empfaengerPersonId;
  }
  await protokoll("anlegen", "kennzahl_abfrage", zeile!.id, null, { ...ohneToken(zeile!), schluessel, ...(bedingtAufgenommen.length ? { bedingtAufgenommen } : {}) });
  return Object.assign(zeile!, { bedingtAufgenommen });
}

type AbfrageBedingung = SQL | undefined;

/** Anfragen mit Unternehmen, Zahl der Kennzahlen und Erinnerung (`ueberfaellig` oder `bald` innerhalb von sieben Tagen) für offene. */
export async function abfrageListe(tx: Tx, bedingung: AbfrageBedingung) {
  const zeilen = await tx
    .select({ a: kennzahlAbfrage, organisation: organisation.name, anzahl: ANZAHL_KENNZAHLEN })
    .from(kennzahlAbfrage)
    .innerJoin(beteiligung, eq(beteiligung.id, kennzahlAbfrage.beteiligungId))
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .where(bedingung)
    .orderBy(desc(kennzahlAbfrage.periodeEnde), asc(organisation.name), asc(kennzahlAbfrage.id));
  return zeilen.map(abfrageZeile());
}

const ANZAHL_KENNZAHLEN = sql<number>`(SELECT count(*)::int FROM kennzahl_abfrage_position p WHERE p.abfrage_id = ${kennzahlAbfrage.id})`;

/** Eine Zeile der Liste ohne Token, mit Ablauf und Erinnerung zum heutigen Tag. */
function abfrageZeile() {
  const tag = heuteIso();
  const inSiebenTagen = new Date(Date.parse(`${tag}T00:00:00Z`) + 7 * TAGE_MS).toISOString().slice(0, 10);
  return <Z extends { a: typeof kennzahlAbfrage.$inferSelect; organisation: string; anzahl: number }>({ a, anzahl, ...rest }: Z) => ({
    ...ohneToken(a),
    ...rest,
    anzahlKennzahlen: anzahl,
    abgelaufen: a.status === "offen" && a.tokenAblauf.getTime() < Date.now(),
    erinnerung: a.status !== "offen" ? null : a.faelligAm < tag ? ("ueberfaellig" as const) : a.faelligAm <= inSiebenTagen ? ("bald" as const) : null,
  });
}

/**
 * Anfragen über alle Fonds, an denen die Person den Bereich Kennzahlen hat (Entscheidung 530), mit Fonds und Organisation der Zeile; seitenweise mit den
 * Sortierwerten Periodenende, Unternehmen und Abfrage. Ohne Recht an einem Fonds erscheinen seine Anfragen nicht.
 */
export async function abfrageListeUebergreifend(tx: Tx, c: Context, filter: { fondsId?: string | undefined; stichtag?: string | undefined; status?: AbfrageStatus | undefined; limit: number; nach: string[] | null }) {
  const { fondsId, stichtag, status, limit, nach } = filter;
  const zeilen = await tx
    .select({ a: kennzahlAbfrage, organisation: organisation.name, organisationId: organisation.id, fondsId: beteiligung.fondsId, fondsName: fonds.name, kurzname: fonds.kurzname, anzahl: ANZAHL_KENNZAHLEN })
    .from(kennzahlAbfrage)
    .innerJoin(beteiligung, eq(beteiligung.id, kennzahlAbfrage.beteiligungId))
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .innerJoin(fonds, eq(fonds.id, beteiligung.fondsId))
    .where(and(
      fondsSichtbar(c, beteiligung.fondsId, "kennzahlen"),
      fondsId ? eq(beteiligung.fondsId, fondsId) : undefined,
      // Stichtag = Ende des abgefragten Zeitraums (Quartal, Entscheidung 533).
      stichtag ? eq(kennzahlAbfrage.periodeEnde, stichtag) : undefined,
      status ? eq(kennzahlAbfrage.status, status) : undefined,
      nach ? or(lt(kennzahlAbfrage.periodeEnde, nach[0]!), and(eq(kennzahlAbfrage.periodeEnde, nach[0]!), or(gt(organisation.name, nach[1]!), and(eq(organisation.name, nach[1]!), gt(kennzahlAbfrage.id, nach[2]!))))) : undefined,
    ))
    .orderBy(desc(kennzahlAbfrage.periodeEnde), asc(organisation.name), asc(kennzahlAbfrage.id))
    .limit(limit + 1);
  const { daten, naechsterCursor } = seite(zeilen, limit, (z) => [z.a.periodeEnde, z.organisation, z.a.id]);
  return { daten: daten.map(abfrageZeile()), naechsterCursor };
}

// Unter /fonds/:id ---------------------------------------------------------------------------------------------------------------

/** Anzahl der Zeilen und Zähler, damit die Übersicht ohne zweite Abfrage auskommt. */
export function fondsKennzahlRouten(db: Db) {
  return new Hono()
    .get("/metrics/selection", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const daten = await lese(db, async (tx) => {
        await ladeFonds(tx, id);
        const zeilen = await tx.select().from(fondsKennzahl).where(eq(fondsKennzahl.fondsId, id)).orderBy(asc(fondsKennzahl.reihenfolge), asc(fondsKennzahl.schluessel));
        const aktuell = new Map((await ladeAktuellenKatalog(tx)).map((d) => [d.schluessel, d]));
        const neueste = await ladeNeueste(tx, zeilen.map((z) => z.schluessel));
        return zeilen.map((z) => ({ schluessel: z.schluessel, reihenfolge: z.reihenfolge, gueltig: aktuell.has(z.schluessel), definition: definitionAntwort(aktuell.get(z.schluessel) ?? neueste.get(z.schluessel)!) }));
      });
      return c.json(portfolioAnApi({ daten }), 200);
    })
    /** Ersetzt die Auswahl des Fonds (Reihenfolge = Reihenfolge der Liste). */
    .put("/metrics/selection", pruefePortfolio("param", idParam), pruefePortfolio("json", auswahlSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { schluessel } = c.req.valid("json");
      if (new Set(schluessel).size !== schluessel.length) return fehlerAntwort(c, 400, "invalid_input", "The input is invalid.", [{ feld: "metricKeys", code: "custom", meldung: "Duplicate entries" }]);
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id, { sperren: true });
        const aktuell = new Set((await ladeAktuellenKatalog(tx)).map((d) => d.schluessel));
        const unbekannt = schluessel.filter((s) => !aktuell.has(s));
        if (unbekannt.length) throw new Fachfehler(404, "metric_not_found", `The metric "${unbekannt[0]}" does not exist in the catalog (or is no longer in effect).`, { schluessel: unbekannt });
        const vorher = (await tx.select().from(fondsKennzahl).where(eq(fondsKennzahl.fondsId, id)).orderBy(asc(fondsKennzahl.reihenfolge))).map((z) => z.schluessel);
        await tx.delete(fondsKennzahl).where(eq(fondsKennzahl.fondsId, id));
        if (schluessel.length) await tx.insert(fondsKennzahl).values(schluessel.map((s, i) => ({ fondsId: id, schluessel: s, reihenfolge: i })));
        await protokoll("aendern", "fonds_kennzahl", id, { schluessel: vorher }, { schluessel });
        return schluessel;
      });
      return c.json(portfolioAnApi({ schluessel: nachher }), 200);
    })
    /** Anfragen des Fonds mit Status je Unternehmen und Erinnerungen. */
    .get("/metrics/metric-requests", pruefePortfolio("param", idParam, { query: abfrageListeAbfrage }), pruefePortfolio("query", abfrageListeAbfrage), async (c) => {
      const { id } = c.req.valid("param");
      const { status } = c.req.valid("query");
      const daten = await lese(db, async (tx) => {
        await ladeFonds(tx, id);
        return abfrageListe(tx, and(eq(beteiligung.fondsId, id), status ? eq(kennzahlAbfrage.status, status) : undefined));
      });
      return c.json(portfolioAnApi({ daten }), 200);
    })
    /**
     * Vollständigkeit je Unternehmen für einen Zeitraum (`periode` = `JJJJ`, `JJJJ-Qn` oder `JJJJ-MM`): angefordert sind die ausgewählten
     * Kennzahlen, deren Erhebung nicht gröber als der Zeitraum ist; eingereicht zählt, was eingereicht oder bestätigt ist, bestätigt, was ein
     * bestätigter Ist-Wert vorliegt. `fehlend` nennt Kennzahlen ohne eingereichten oder bestätigten Wert, `zuPruefen` die eingereichten, noch
     * nicht bestätigten. Beim Mittelabfluss zählen im Quartal die drei Monatswerte.
     */
    .get("/metrics/overview", pruefePortfolio("param", idParam, { query: uebersichtAbfrage }), pruefePortfolio("query", uebersichtAbfrage), async (c) => {
      const { id } = c.req.valid("param");
      const zeitraum = kpiZeitraumAus(c.req.valid("query").periode);
      if (!zeitraum) return fehlerAntwort(c, 400, "metric_period_invalid", "The period must be a full calendar month, calendar quarter or calendar year (YYYY, YYYY-Qn or YYYY-MM).");
      const daten = await lese(db, async (tx) => {
        await ladeFonds(tx, id);
        return uebersicht(tx, id, zeitraum);
      });
      return c.json(portfolioAnApi(daten), 200);
    });
}

async function uebersicht(tx: Tx, fondsId: string, zeitraum: { beginn: string; ende: string; art: KpiPeriodenart }) {
  const auswahl = await ladeKennzahlAuswahl(tx, fondsId);
  const unternehmen = await tx
    .select({ id: beteiligung.id, organisation: organisation.name, organisationId: beteiligung.organisationId })
    .from(beteiligung)
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .where(and(eq(beteiligung.fondsId, fondsId), eq(beteiligung.status, "aktiv")))
    .orderBy(asc(organisation.name), asc(beteiligung.id));
  const jeUnternehmen = new Map(unternehmen.map((u) => [u.id, auswahl.fuer(u.id)]));
  const schluessel = [...new Set([...jeUnternehmen.values()].flat())];
  const katalog = await ladeKatalogVersionen(tx, schluessel);
  const defs = schluessel.flatMap((s) => katalogVersionAm(katalog.get(s), zeitraum.ende) ?? [])
    .filter((d) => kpiZeitraumPasst(zeitraum.art, d.periodizitaet));
  const nachSchluessel = new Map(defs.map((d) => [d.schluessel, d]));
  const monate = zeitraum.art === "quartal" ? [1, 2, 3].map((monat) => monatImQuartal(zeitraum.beginn, monat)) : [];
  const istZeitraum = (periode: { beginn: string; ende: string }) =>
    and(eq(kennzahlWert.periodeBeginn, periode.beginn), eq(kennzahlWert.periodeEnde, periode.ende));
  const werte = defs.length
    ? await tx
        .select({ w: kennzahlWert, schluessel: kennzahlDefinition.schluessel })
        .from(kennzahlWert)
        .innerJoin(kennzahlDefinition, eq(kennzahlDefinition.id, kennzahlWert.definitionId))
        .innerJoin(beteiligung, eq(beteiligung.id, kennzahlWert.beteiligungId))
        .where(and(eq(beteiligung.fondsId, fondsId), or(istZeitraum(zeitraum), monate.length ? and(eq(kennzahlDefinition.schluessel, MITTELABFLUSS), or(...monate.map(istZeitraum))) : undefined), eq(kennzahlWert.szenario, "ist"), isNull(kennzahlWert.verworfenAm), inArray(kennzahlDefinition.schluessel, defs.map((d) => d.schluessel))))
    : [];
  const abfragen = await abfrageListe(tx, and(eq(beteiligung.fondsId, fondsId), eq(kennzahlAbfrage.art, "kennzahlen"), eq(kennzahlAbfrage.periodeBeginn, zeitraum.beginn), eq(kennzahlAbfrage.periodeEnde, zeitraum.ende)));
  const zeilen = unternehmen.map((u) => {
    const meine = werte.filter((x) => x.w.beteiligungId === u.id);
    const erwartet = (jeUnternehmen.get(u.id) ?? []).flatMap((s) => nachSchluessel.get(s) ?? []);
    const vollstaendig = (d: KennzahlDefinition, nurBestaetigte: boolean) => {
      const perioden = d.schluessel === MITTELABFLUSS && monate.length ? monate : [zeitraum];
      return perioden.every((p) => meine.some(({ w, schluessel }) => schluessel === d.schluessel
        && w.periodeBeginn === p.beginn && w.periodeEnde === p.ende
        && (w.status === "bestaetigt" || (!nurBestaetigte && w.status === "eingereicht"))));
    };
    const bestaetigt = erwartet.filter((d) => vollstaendig(d, true));
    const eingereicht = erwartet.filter((d) => vollstaendig(d, false));
    const abfrage = abfragen.find((a) => a.beteiligungId === u.id && a.status !== "widerrufen") ?? abfragen.find((a) => a.beteiligungId === u.id) ?? null;
    return {
      beteiligungId: u.id,
      organisation: u.organisation,
      organisationId: u.organisationId,
      angefordert: erwartet.length,
      angeforderteSchluessel: erwartet.map((d) => d.schluessel),
      eingereicht: eingereicht.length,
      bestaetigt: bestaetigt.length,
      /** Ohne eingereichten oder bestätigten Wert (Rückmeldung aus dem Bewertungstest: eingereichte Werte fehlen nicht). */
      fehlend: erwartet.filter((d) => !eingereicht.includes(d)).map((d) => d.schluessel),
      /** Eingereicht, aber noch nicht bestätigt. */
      zuPruefen: eingereicht.filter((d) => !bestaetigt.includes(d)).map((d) => d.schluessel),
      abfrage: abfrage ? { id: abfrage.id, status: abfrage.status, faelligAm: abfrage.faelligAm, erinnerung: abfrage.erinnerung, abgelaufen: abfrage.abgelaufen } : null,
    };
  });
  return {
    fondsId,
    periode: { beginn: zeitraum.beginn, ende: zeitraum.ende, art: zeitraum.art },
    kennzahlen: defs.map(definitionAntwort),
    unternehmen: zeilen,
    summe: { angefordert: zeilen.reduce((s, z) => s + z.angefordert, 0), eingereicht: zeilen.reduce((s, z) => s + z.eingereicht, 0), bestaetigt: zeilen.reduce((s, z) => s + z.bestaetigt, 0) },
  };
}
