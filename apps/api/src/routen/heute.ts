import { and, asc, eq, gte, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono, type Context } from "hono";
import { aktivitaet, aktivitaetSync, aufgabe, beleg, belegStufe, bericht, berichtFreigabe, beteiligung, deal, fonds, kapitalbuchungEntwurf, meldeFreigabe, meldeLauf, organisation, type Db } from "@carraway/db";
import { aktuellerAkteur, sichtbareFonds, type Akteur } from "../anmeldung/akteur";
import { hatBereich, type Bereich } from "../rechte/bereiche";
import { dealSichtbar } from "../rechte/sichtbarkeit";
import { ausstehendeFreigaben } from "../instrumente/bewertungsarbeitsraum";
import { urheberVon } from "../instrumente/kapitalentwurf";
import { bisherigeBearbeiter as berichtBearbeiter, aktiveFreigaben } from "./berichtsfreigabe";
import { bisherigeBearbeiter as laufBearbeiter } from "../melde/lauf";
import { BELEG_STUFEN } from "./belege";
import { ladeWiedervorlagen } from "./aktivitaeten";
import { heute } from "../schreiben";
import { ladeQuartal, letztesQuartalsende } from "./quartal";
import { lese, type Tx } from "../zeitlimit";

/**
 * Heute: „offen für mich“ (Entscheidung 531, Tabelle in docs/portfolio-model.md). Jede Quelle filtert auf dem Server nach Bereich und Fonds und nutzt
 * dieselben Bedingungen wie die Fachseite, auf die ihre Zeilen führen. Ohne Bereich bleibt eine Quelle leer; Freigaben gibt es nur für Menschen. Jede Zeile
 * hat genau eine Aktion: den Pfad `path` auf ihre Heimatseite (öffentliche Adresse mit englischen Suchparametern), wo Freigabe und Vier-Augen-Prüfung
 * geschehen.
 */

export const HEUTE_GRENZE = 50;
const TERMIN_TAGE = 7;
/** Fristen im Quartal erscheinen ab so vielen Tagen vor der Fälligkeit (und überfällig, solange der Schritt offen ist). */
export const FRIST_VORLAUF_TAGE = 14;

export type HeuteQuelle =
  | "followUps"
  | "tasks"
  | "appointments"
  | "valuations"
  | "capitalDrafts"
  | "reports"
  | "filings"
  | "vouchers"
  | "dealInbox"
  | "deadlines"
  | "morningList";

export interface HeuteZeile {
  id: string;
  title: string;
  detail: string | null;
  date: string | null;
  overdue: boolean;
  fundId: string | null;
  fundName: string | null;
  count: number | null;
  path: string;
}

export interface HeuteAbschnitt {
  source: HeuteQuelle;
  rows: HeuteZeile[];
  truncated: boolean;
  /** Termine sind nur zur Ansicht und zählen nicht im Zähler der Kopfzeile. */
  counted: boolean;
}

/** Beitrag einer Erweiterung (Morgenliste): liefert die Zeilen, die die Person sehen darf. */
export type HeuteBeitrag = (tx: Tx, akteur: Akteur) => Promise<HeuteZeile[]>;

const zeile = (z: Partial<HeuteZeile> & Pick<HeuteZeile, "id" | "title" | "path">): HeuteZeile => ({ detail: null, date: null, overdue: false, fundId: null, fundName: null, count: null, ...z });

/** Fonds, an denen die Person im Bereich freigeben darf; leer ohne Bereich und für API-Schlüssel. */
function freigabeFonds(akteur: Akteur, bereich: Bereich): string[] | "alle" {
  if (akteur.technisch || !hatBereich(akteur, bereich)) return [];
  return sichtbareFonds(akteur, "freigeber", bereich);
}
const imFonds = (fondsIds: string[] | "alle", spalte: Parameters<typeof inArray>[0]): SQL | undefined => (fondsIds === "alle" ? undefined : inArray(spalte, fondsIds));

const istDatumBisHeute = (datum: string | null, heuteIso: string) => datum !== null && datum < heuteIso;

async function wiedervorlagen(tx: Tx, c: Context, heuteIso: string): Promise<HeuteZeile[]> {
  const akteur = aktuellerAkteur(c);
  if (!hatBereich(akteur, "kontakte")) return [];
  const zeilen = await ladeWiedervorlagen(tx, c, heuteIso, akteur.id);
  return zeilen.map((z) => {
    const person = z.person?.id ? `${z.person.vorname ?? ""} ${z.person.nachname ?? ""}`.trim() : null;
    const ziel = z.deal?.id ? `/deals/${z.deal.id}` : z.organisation?.id ? `/organizations/${z.organisation.id}` : z.person?.id ? `/people/${z.person.id}` : "/follow-ups?assignee=me";
    return zeile({ id: z.id, title: z.titel ?? "", detail: z.deal?.titel ?? z.organisation?.name ?? person, date: z.wiedervorlage, overdue: z.ueberfaellig, fundId: z.dealFondsId, path: ziel });
  });
}

async function aufgaben(tx: Tx, c: Context, heuteIso: string): Promise<HeuteZeile[]> {
  const akteur = aktuellerAkteur(c);
  if (!hatBereich(akteur, "kontakte")) return [];
  const sichtbar = dealSichtbar(c);
  const zeilen = await tx
    .select({ id: aufgabe.id, titel: aufgabe.titel, faellig: aufgabe.faellig, organisationId: organisation.id, organisation: organisation.name, dealId: deal.id, deal: deal.titel, dealFondsId: deal.fondsId, personId: aufgabe.personId })
    .from(aufgabe)
    .leftJoin(organisation, eq(organisation.id, aufgabe.organisationId))
    .leftJoin(deal, eq(deal.id, aufgabe.dealId))
    .where(and(eq(aufgabe.zustaendig, akteur.id), isNull(aufgabe.erledigtAm), or(isNull(aufgabe.faellig), lte(aufgabe.faellig, heuteIso)), sichtbar ? or(isNull(aufgabe.dealId), sichtbar) : undefined))
    .orderBy(sql`${aufgabe.faellig} ASC NULLS LAST`, asc(aufgabe.id))
    .limit(HEUTE_GRENZE + 1);
  return zeilen.map((z) => {
    const ziel = z.dealId ? `/deals/${z.dealId}` : z.organisationId ? `/organizations/${z.organisationId}` : z.personId ? `/people/${z.personId}` : null;
    const path = ziel ? `${ziel}?tab=tasks&highlight=${z.id}` : "/follow-ups?assignee=me";
    return zeile({ id: z.id, title: z.titel, detail: z.deal ?? z.organisation, date: z.faellig, overdue: istDatumBisHeute(z.faellig, heuteIso), fundId: z.dealFondsId, path });
  });
}

async function termine(tx: Tx, c: Context): Promise<HeuteZeile[]> {
  const akteur = aktuellerAkteur(c);
  if (!hatBereich(akteur, "kontakte")) return [];
  const sichtbar = dealSichtbar(c);
  const jetzt = new Date();
  const bis = new Date(jetzt.getTime() + TERMIN_TAGE * 86_400_000);
  const zeilen = await tx
    .select({ id: aktivitaet.id, titel: aktivitaet.titel, beginn: aktivitaetSync.beginn, organisationId: organisation.id, organisation: organisation.name, dealId: aktivitaet.dealId, personId: aktivitaet.personId })
    .from(aktivitaet)
    .innerJoin(aktivitaetSync, eq(aktivitaetSync.aktivitaetId, aktivitaet.id))
    .leftJoin(deal, eq(deal.id, aktivitaet.dealId))
    .leftJoin(organisation, eq(organisation.id, sql`coalesce(${aktivitaet.organisationId}, ${deal.organisationId})`))
    .where(and(eq(aktivitaet.art, "termin"), gte(aktivitaetSync.beginn, jetzt), lte(aktivitaetSync.beginn, bis), eq(aktivitaetSync.benutzerId, akteur.id), sichtbar ? or(isNull(aktivitaet.dealId), sichtbar) : undefined))
    .orderBy(asc(aktivitaetSync.beginn), asc(aktivitaet.id))
    .limit(HEUTE_GRENZE + 1);
  return zeilen.map((z) => {
    const ziel = z.dealId ? `/deals/${z.dealId}` : z.organisationId ? `/organizations/${z.organisationId}` : z.personId ? `/people/${z.personId}` : "/follow-ups";
    return zeile({ id: z.id, title: z.titel ?? "", detail: z.organisation, date: z.beginn ? new Date(z.beginn).toISOString() : null, path: ziel });
  });
}

/**
 * Bewertungen: eine Zeile je Fonds und Stichtag, aus derselben Abfrage wie die Freigaben der Übersicht (freigabebereit, nicht Urheber, keine eigene
 * Freigabe). Geprüft werden höchstens 50 Entwürfe; sind es mehr, ist die Quelle gekürzt.
 */
async function bewertungen(tx: Tx, akteur: Akteur): Promise<{ zeilen: HeuteZeile[]; gekuerzt: boolean }> {
  if (!hatBereich(akteur, "portfolio")) return { zeilen: [], gekuerzt: false };
  const offen = await ausstehendeFreigaben(tx, akteur, undefined, HEUTE_GRENZE);
  const gruppen = new Map<string, HeuteZeile>();
  for (const v of offen) {
    const schluessel = `${v.fundId}|${v.asOfDate}`;
    const g = gruppen.get(schluessel);
    if (g) g.count = (g.count ?? 0) + 1;
    else gruppen.set(schluessel, zeile({ id: schluessel, title: v.fundName, date: v.asOfDate, fundId: v.fundId, fundName: v.fundName, count: 1, path: `/funds/${v.fundId}/valuation-round?asOf=${v.asOfDate}&freigabe=true` }));
  }
  return { zeilen: [...gruppen.values()], gekuerzt: offen.length === HEUTE_GRENZE };
}

/** Kapitalbuchungen: Entwürfe, die die Person freigeben darf (weder Urheber noch schon freigegeben, wie `gibKapitalentwurfFrei`). */
async function kapitalentwuerfe(tx: Tx, akteur: Akteur): Promise<HeuteZeile[]> {
  const ids = freigabeFonds(akteur, "finanzen");
  if (ids !== "alle" && !ids.length) return [];
  const zeilen = await tx
    .select({ e: kapitalbuchungEntwurf, fondsName: fonds.name })
    .from(kapitalbuchungEntwurf)
    .innerJoin(fonds, eq(fonds.id, kapitalbuchungEntwurf.fondsId))
    .where(and(eq(kapitalbuchungEntwurf.status, "entwurf"), imFonds(ids, kapitalbuchungEntwurf.fondsId),
      ne(kapitalbuchungEntwurf.erstelltVon, akteur.id),
      sql`NOT ${kapitalbuchungEntwurf.entwurfUrheber} @> ${JSON.stringify([akteur.id])}::jsonb`,
      sql`NOT ${kapitalbuchungEntwurf.freigaben} @> ${JSON.stringify([{ von: akteur.id }])}::jsonb`))
    .orderBy(asc(kapitalbuchungEntwurf.valuta), asc(kapitalbuchungEntwurf.id))
    .limit(HEUTE_GRENZE + 1);
  return zeilen
    .filter(({ e }) => !urheberVon(e).includes(akteur.id))
    .map(({ e, fondsName }) => zeile({ id: e.id, title: fondsName, detail: e.betrag, date: e.valuta, fundId: e.fondsId, fundName: fondsName, path: `/funds/${e.fondsId}/capital` }));
}

/** Gültige Freigaben je Vorgang aus einem Protokoll (eine Abfrage für alle Kandidaten). */
function freigabenJe<T extends { ergebnis: string; akteur: string }>(protokoll: T[], schluessel: (z: T) => string) {
  const je = new Map<string, T[]>();
  for (const z of protokoll) je.set(schluessel(z), [...(je.get(schluessel(z)) ?? []), z]);
  return (id: string) => aktiveFreigaben(je.get(id) ?? []);
}

/** Berichte mit einer nächsten Stufe, die die Person freigeben darf (Regeln aus `POST /reports/:id/stage`). */
async function berichte(tx: Tx, akteur: Akteur): Promise<HeuteZeile[]> {
  const ids = freigabeFonds(akteur, "berichte");
  if (ids !== "alle" && !ids.length) return [];
  const halter = alias(beteiligung, "halter");
  const fondsSpalte = sql<string>`coalesce(${bericht.fondsId}, ${halter.fondsId})`;
  const kandidaten = await tx
    .select({ id: bericht.id, art: bericht.art, stichtag: bericht.stichtag, fondsId: fondsSpalte, fondsName: fonds.name, organisation: organisation.name })
    .from(bericht)
    .leftJoin(halter, eq(halter.id, bericht.beteiligungId))
    .leftJoin(organisation, eq(organisation.id, halter.organisationId))
    .innerJoin(fonds, eq(fonds.id, fondsSpalte))
    .where(and(inArray(bericht.status, ["entwurf", "geprueft"]), ne(bericht.erstelltVon, akteur.id), sql`jsonb_array_length(${bericht.freigabestufen}) > ${bericht.naechsteStufe}`,
      ids === "alle" ? undefined : sql`${fondsSpalte} IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`))
    .orderBy(asc(bericht.stichtag), asc(bericht.id))
    .limit(HEUTE_GRENZE + 1);
  if (!kandidaten.length) return [];
  const aktiv = freigabenJe(
    await tx.select().from(berichtFreigabe).where(inArray(berichtFreigabe.berichtId, kandidaten.map((k) => k.id))).orderBy(asc(berichtFreigabe.am), asc(berichtFreigabe.id)),
    (z) => z.berichtId,
  );
  const zeilen: HeuteZeile[] = [];
  for (const k of kandidaten) {
    if (aktiv(k.id).includes(akteur.id)) continue;
    if ((await berichtBearbeiter(tx, k.id)).has(akteur.id)) continue;
    zeilen.push(zeile({ id: k.id, title: k.fondsName, detail: k.organisation, date: k.stichtag, fundId: k.fondsId, fundName: k.fondsName, path: `/reports/${k.id}` }));
  }
  return zeilen;
}

/** Meldeläufe mit einer nächsten Stufe (Regeln aus `POST /reporting-runs/:id/stage`). */
async function meldelaeufe(tx: Tx, akteur: Akteur): Promise<HeuteZeile[]> {
  const ids = freigabeFonds(akteur, "meldewesen");
  if (ids !== "alle" && !ids.length) return [];
  const kandidaten = await tx
    .select({ id: meldeLauf.id, periode: meldeLauf.periodeKennung, ende: meldeLauf.periodeEnde, fondsId: meldeLauf.fondsId, fondsName: fonds.name })
    .from(meldeLauf)
    .innerJoin(fonds, eq(fonds.id, meldeLauf.fondsId))
    .where(and(inArray(meldeLauf.status, ["entwurf", "geprueft"]), ne(meldeLauf.erstelltVon, akteur.id), sql`jsonb_array_length(${meldeLauf.freigabestufen}) > ${meldeLauf.naechsteStufe}`, imFonds(ids, meldeLauf.fondsId)))
    .orderBy(asc(meldeLauf.periodeEnde), asc(meldeLauf.id))
    .limit(HEUTE_GRENZE + 1);
  if (!kandidaten.length) return [];
  const aktiv = freigabenJe(
    await tx.select().from(meldeFreigabe).where(inArray(meldeFreigabe.laufId, kandidaten.map((k) => k.id))).orderBy(asc(meldeFreigabe.am), asc(meldeFreigabe.id)),
    (z) => z.laufId,
  );
  const zeilen: HeuteZeile[] = [];
  for (const k of kandidaten) {
    if (aktiv(k.id).includes(akteur.id)) continue;
    if ((await laufBearbeiter(tx, k.id)).has(akteur.id)) continue;
    zeilen.push(zeile({ id: k.id, title: k.periode, date: k.ende, fundId: k.fondsId, fundName: k.fondsName, path: `/filings/${k.id}` }));
  }
  return zeilen;
}

/** Belege vor der letzten Stufe ohne Befunde (Regeln aus `POST /vouchers/:id/stage`). */
async function belege(tx: Tx, akteur: Akteur): Promise<HeuteZeile[]> {
  const ids = freigabeFonds(akteur, "finanzen");
  if (ids !== "alle" && !ids.length) return [];
  const kandidaten = await tx
    .select({ id: beleg.id, art: beleg.art, nummer: beleg.belegnummer, am: beleg.erstelltAm, fondsId: beleg.fondsId, fondsName: fonds.name })
    .from(beleg)
    .innerJoin(fonds, eq(fonds.id, beleg.fondsId))
    .where(and(inArray(beleg.status, ["entwurf", "geprueft"]), ne(beleg.erstelltVon, akteur.id), sql`jsonb_array_length(${beleg.befunde}) = 0`, sql`${beleg.naechsteStufe} < ${BELEG_STUFEN.length}`, imFonds(ids, beleg.fondsId)))
    .orderBy(asc(beleg.erstelltAm), asc(beleg.id))
    .limit(HEUTE_GRENZE + 1);
  if (!kandidaten.length) return [];
  const aktiv = freigabenJe(
    await tx.select().from(belegStufe).where(inArray(belegStufe.belegId, kandidaten.map((k) => k.id))).orderBy(asc(belegStufe.am), asc(belegStufe.id)),
    (z) => z.belegId,
  );
  return kandidaten
    .filter((k) => !aktiv(k.id).includes(akteur.id))
    .map((k) => zeile({ id: k.id, title: k.nummer ?? k.art, detail: k.nummer ? k.art : null, date: k.am ? new Date(k.am).toISOString().slice(0, 10) : null, fundId: k.fondsId, fundName: k.fondsName, path: `/vouchers/${k.id}` }));
}

/** Eingang des Dealflows: offene Deals ohne Investmentmanager und Projektleitung, wie im Eingang der Arbeitsliste; eine Zeile mit der Anzahl. */
export async function dealEingang(tx: Tx, c: Context): Promise<number> {
  const sichtbar = dealSichtbar(c);
  const [z] = await tx.select({ n: sql<number>`count(*)::int` }).from(deal)
    .where(and(eq(deal.status, "offen"), isNull(deal.investmentmanagerId), isNull(deal.projektleiterId), sichtbar));
  return z?.n ?? 0;
}

async function eingang(tx: Tx, c: Context): Promise<HeuteZeile[]> {
  if (!hatBereich(aktuellerAkteur(c), "dealflow")) return [];
  const n = await dealEingang(tx, c);
  return n ? [zeile({ id: "deal-inbox", title: "", count: n, path: "/dealflow?section=inbox" })] : [];
}

/**
 * Fristen im Quartal (Issue #683): offene Schritte des letzten Quartalsendes, die in höchstens 14 Tagen fällig oder überfällig sind, je Fonds mit
 * eingestellten Fristen. Rechte und Erledigt-Stand wie auf der Seite Quartal; ist der Stand unbekannt (Stufe nicht sichtbar), erscheint die Frist nicht.
 * `detail` ist der öffentliche Name des Schritts, `count` die Tage bis zur Fälligkeit.
 */
async function fristen(tx: Tx, c: Context, heuteIso: string): Promise<HeuteZeile[]> {
  const [mit] = await tx.select({ id: fonds.id }).from(fonds).where(sql`${fonds.quartalsfristen} is not null`).limit(1);
  if (!mit) return [];
  const stichtag = letztesQuartalsende(heuteIso);
  const q = await ladeQuartal(tx, c, stichtag);
  return q.funds.flatMap((f) => f.deadlines
    .filter((d) => d.done === false && d.daysLeft <= FRIST_VORLAUF_TAGE)
    .map((d) => zeile({ id: `frist-${f.fundId}-${d.step}`, title: f.fundName, detail: d.step, date: d.dueOn, overdue: d.daysLeft < 0, fundId: f.fundId, fundName: f.fundName, count: d.daysLeft, path: `/quarter?asOf=${stichtag}` })));
}

const abschnitt = (source: HeuteQuelle, rows: HeuteZeile[], counted = true, gekuerzt = false): HeuteAbschnitt => ({ source, rows: rows.slice(0, HEUTE_GRENZE), truncated: gekuerzt || rows.length > HEUTE_GRENZE, counted });

export async function ladeHeute(tx: Tx, c: Context, beitraege: readonly HeuteBeitrag[]): Promise<HeuteAbschnitt[]> {
  const akteur = aktuellerAkteur(c);
  const heuteIso = heute();
  const bewertet = await bewertungen(tx, akteur);
  const abschnitte = [
    abschnitt("followUps", await wiedervorlagen(tx, c, heuteIso)),
    abschnitt("tasks", await aufgaben(tx, c, heuteIso)),
    abschnitt("valuations", bewertet.zeilen, true, bewertet.gekuerzt),
    abschnitt("capitalDrafts", await kapitalentwuerfe(tx, akteur)),
    abschnitt("reports", await berichte(tx, akteur)),
    abschnitt("filings", await meldelaeufe(tx, akteur)),
    abschnitt("vouchers", await belege(tx, akteur)),
    abschnitt("dealInbox", await eingang(tx, c)),
    abschnitt("deadlines", await fristen(tx, c, heuteIso)),
    abschnitt("appointments", await termine(tx, c), false),
  ];
  if (beitraege.length) {
    const zeilen: HeuteZeile[] = [];
    for (const b of beitraege) zeilen.push(...(await b(tx, akteur)));
    abschnitte.push(abschnitt("morningList", zeilen));
  }
  return abschnitte;
}

/** Zähler der Kopfzeile: alle gezählten Zeilen (ohne Termine), gekürzte Quellen mit ihrer Grenze. */
export const zaehleHeute = (abschnitte: HeuteAbschnitt[]) => abschnitte.reduce((summe, a) => summe + (a.counted ? a.rows.length : 0), 0);

export function heuteRouten(db: Db, beitraege: readonly HeuteBeitrag[] = []) {
  return new Hono()
    .get("/", async (c) => {
      const sections = await lese(db, (tx) => ladeHeute(tx, c, beitraege));
      return c.json({ sections, count: zaehleHeute(sections) }, 200);
    })
    .get("/count", async (c) => {
      const sections = await lese(db, (tx) => ladeHeute(tx, c, beitraege));
      return c.json({ count: zaehleHeute(sections), overdue: sections.reduce((n, a) => n + (a.counted ? a.rows.filter((r) => r.overdue).length : 0), 0) }, 200);
    });
}

