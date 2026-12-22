import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { sql } from "drizzle-orm";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legeInvestorAn, legePersonAn, person, type Testperson } from "./hilfen-auth";
import { fristenErledigt, letztesQuartalsende } from "../routen/quartal";

/**
 * Quartal (Entscheidung 533): `GET /quarter?asOf=` zählt je Fonds und Stufe nach Status. Jede Zahl stimmt mit der Liste der Fachseite überein, auf die
 * sie verweist (gleicher Stichtag, Status und Fonds). Stufen ohne Bereich fehlen am Fonds. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const F1 = "00000000-0000-4000-8000-0000000000e1";
const F2 = "00000000-0000-4000-8000-0000000000e2";
const Q = "2026-06-30";
const ADMIN = person("quartal-admin", { globalVerwalter: true });
const BETRACHTER_F1 = person("quartal-betrachter-f1", { rollen: { [F1]: "betrachter" } });
const gemischt = person("quartal-portfolio-f1-kennzahlen-berichte-f2");
const meldewesenZwei = person("quartal-meldewesen-f2");
const nurKontakte = person("quartal-nur-kontakte");
const INVESTOR = person("quartal-investor");
const holen = (pfad: string, als: Testperson = ADMIN) => t.requestApi(pfad, { als });

type Stufen = Partial<Record<"requests" | "valuations" | "reports" | "filings", Record<string, number>>>;
type Quartal = { asOf: string; funds: { fundId: string; stages: Stufen; companies?: number }[]; total: Stufen };

async function quartal(als: Testperson, asOf = Q): Promise<Quartal> {
  const antwort = await holen(`/quarter?asOf=${asOf}`, als);
  expect(antwort.status).toBe(200);
  return (await json(antwort)) as Quartal;
}

/** Zählt eine Liste der Fachseite mit genau dem Filter des Links (alle Seiten). */
async function listenZahl(stufe: keyof Stufen, fundId: string, status: string, als: Testperson): Promise<number> {
  const pfade: Record<keyof Stufen, string> = {
    requests: `/metrics/metric-requests?asOf=${Q}&fundId=${fundId}&status=${status}&limit=200`,
    valuations: `/valuations?asOf=${Q}&fundId=${fundId}&limit=200`,
    reports: `/reports?asOf=${Q}&fundId=${fundId}&status=${status}&limit=200`,
    filings: `/reporting-runs?asOf=${Q}&fundId=${fundId}&status=${status}&limit=200`,
  };
  const antwort = await holen(pfade[stufe], als);
  expect(antwort.status, pfade[stufe]).toBe(200);
  const d = (await json(antwort)) as { data: { drafts?: number; approved?: number }[] };
  if (stufe !== "valuations") return d.data.length;
  // Bewertungen: eine Zeile je Fonds und Stichtag mit den Zählern der Liste.
  return d.data.reduce((n, z) => n + ((status === "draft" ? z.drafts : z.approved) ?? 0), 0);
}

beforeAll(async () => {
  await leeren(db);
  await db.execute(sql`TRUNCATE TABLE melde_datei, melde_freigabe, melde_wert, melde_lauf CASCADE`);
  await db.insert(s.fonds).values([
    { id: F1, name: "Quartalsfonds Eins", kurzname: "QE1", vintage: 2024, zeichnungskapital: "10000000.00" },
    { id: F2, name: "Quartalsfonds Zwei", kurzname: "QE2", vintage: 2025, zeichnungskapital: "10000000.00" },
  ]);
  const orgs = await db.insert(s.organisation).values([{ name: "Lichtweg Optik GmbH", art: "unternehmen" }, { name: "Feldmark Agrar GmbH", art: "unternehmen" }]).returning();
  const positionen = await db
    .insert(s.beteiligung)
    .values([F1, F2].flatMap((fondsId) => orgs.map((o) => ({ fondsId, organisationId: o.id, instrument: "offene_beteiligung" as const, erstinvestment: "2024-03-01" }))))
    .returning();
  for (const [i, b] of positionen.entries()) {
    await db.insert(s.bewertung).values([
      { beteiligungId: b.id, stichtag: Q, wert: "1200000.00", methode: "sonstige", status: i % 2 ? "freigegeben" : "entwurf", erstelltVon: "jemand-anderes" },
      // Anderer Stichtag zählt nicht.
      { beteiligungId: b.id, stichtag: "2026-03-31", wert: "1000000.00", methode: "letzte_runde", status: "freigegeben" },
    ]);
    await db.insert(s.kennzahlAbfrage).values([
      { beteiligungId: b.id, periodeBeginn: "2026-04-01", periodeEnde: Q, faelligAm: "2026-07-31", status: i === 0 ? "eingereicht" : "offen", tokenHash: `q-${b.id}`, tokenAblauf: new Date("2027-01-01"), erstelltVon: "test" },
      { beteiligungId: b.id, periodeBeginn: "2026-01-01", periodeEnde: "2026-03-31", faelligAm: "2026-04-30", status: "bestaetigt", tokenHash: `q1-${b.id}`, tokenAblauf: new Date("2027-01-01"), erstelltVon: "test" },
    ]);
  }
  await db.insert(s.bericht).values([
    { fondsId: F1, stichtag: Q, art: "fondsbericht", format: "pdf", sprache: "de", freigabestufen: [], erstelltVon: "test" },
    { fondsId: F2, stichtag: Q, art: "fondsbericht", format: "pdf", sprache: "de", freigabestufen: [], status: "freigegeben", erstelltVon: "test" },
    { fondsId: F2, stichtag: "2026-03-31", art: "fondsbericht", format: "pdf", sprache: "de", freigabestufen: [], erstelltVon: "test" },
  ]);
  const [definition] = await db.select().from(s.meldeDefinition).limit(1);
  await db.insert(s.meldeLauf).values([F1, F2].map((fondsId) => ({
    fondsId, definitionId: definition!.id, definitionSchluessel: definition!.schluessel, definitionVersion: definition!.version, definition: { ...(definition!.definition as object), meta: { bezeichnungDe: "Testmeldung", bezeichnungEn: "Test filing", herausgeber: "Testhaus" } },
    format: definition!.format, sprache: "de", periodeArt: definition!.rhythmus, periodeKennung: "2026-Q2", periodeBeginn: "2026-04-01", periodeEnde: Q,
    stand: new Date(), freigabestufen: [], erstelltVon: "test",
  })));

  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  const anfrage = (pfad: string, body: unknown) => t.request(pfad, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const rolle = async (name: string, areas: string[]) => (await json(await anfrage("/permissions/roles", { name, areas }))).id as string;
  const gruppe = async (name: string, fundAreas: Record<string, string[]>, areas: string[], mitglied: Testperson) => {
    const antwort = await anfrage("/permissions/groups", { name, level: "viewer", fundsRestricted: true, areasPerFund: true, fundIds: Object.keys(fundAreas), fundAreas, roleIds: [await rolle(name, areas)], memberIds: [await legePersonAn(db, mitglied)] });
    expect(antwort.status, name).toBe(201);
  };
  await gruppe("Portfolio eins, Kennzahlen und Berichte zwei", { [F1]: ["portfolio"], [F2]: ["metrics", "reports"] }, ["portfolio", "metrics", "reports"], gemischt);
  await gruppe("Meldewesen am zweiten Fonds", { [F2]: ["regulatory_reporting"] }, ["regulatory_reporting"], meldewesenZwei);
  await gruppe("Nur Kontakte", { [F1]: ["contacts"], [F2]: ["contacts"] }, ["contacts"], nurKontakte);
  await legePersonAn(db, BETRACHTER_F1);
  await legeInvestorAn(db, INVESTOR, [orgs[0]!.id]);
});
afterAll(async () => {
  await db.execute(sql`DELETE FROM nutzergruppe`);
  await db.execute(sql`DELETE FROM rechterolle`);
  await db.execute(sql`TRUNCATE TABLE melde_datei, melde_freigabe, melde_wert, melde_lauf CASCADE`);
  await leeren(db);
  await pool.end();
});

describe("GET /quarter", () => {
  it("zählt je Fonds und Stufe nach Status; die Summe ist die Summe der Fonds", async () => {
    const q = await quartal(ADMIN);
    expect(q.asOf).toBe(Q);
    const eins = q.funds.find((f) => f.fundId === F1)!;
    expect(eins.stages.valuations).toEqual({ draft: 1, approved: 1 });
    expect(eins.stages.requests).toEqual({ open: 1, submitted: 1, confirmed: 0, revoked: 0 });
    expect(eins.stages.reports).toEqual({ draft: 1, reviewed: 0, approved: 0 });
    expect(eins.stages.filings).toEqual({ draft: 1, reviewed: 0, approved: 0 });
    expect(q.total.valuations).toEqual({ draft: 2, approved: 2 });
    expect(q.total.reports).toEqual({ draft: 1, reviewed: 0, approved: 1 });
  });

  it("nennt je Fonds die Zahl der Beteiligungen zum Stichtag, nur mit Sicht auf die Bewertungen", async () => {
    const vorEinstieg = await quartal(ADMIN, "2000-03-31");
    expect(vorEinstieg.funds.find((f) => f.fundId === F1)!.companies).toBe(0);
    expect((await quartal(ADMIN)).funds.find((f) => f.fundId === F1)!.companies).toBeGreaterThan(0);
    expect((await quartal(meldewesenZwei)).funds[0]!.companies).toBeUndefined();
  });

  it.each<[string, Testperson, Record<string, (keyof Stufen)[]>]>([
    ["Verwalter global", ADMIN, { [F1]: ["requests", "valuations", "reports", "filings"], [F2]: ["requests", "valuations", "reports", "filings"] }],
    ["Betrachter am ersten Fonds", BETRACHTER_F1, { [F1]: ["requests", "valuations", "reports", "filings"] }],
    ["Portfolio an Fonds 1, Kennzahlen und Berichte an Fonds 2", gemischt, { [F1]: ["valuations"], [F2]: ["requests", "reports"] }],
    ["nur Meldewesen an Fonds 2", meldewesenZwei, { [F2]: ["filings"] }],
    ["nur Kontakte", nurKontakte, {}],
  ])("Rechte und Zahlen wie auf den Fachseiten: %s", async (_name, als, erwartet) => {
    const q = await quartal(als);
    expect(Object.fromEntries(q.funds.map((f) => [f.fundId, Object.keys(f.stages).sort()]))).toEqual(Object.fromEntries(Object.entries(erwartet).map(([f, st]) => [f, [...st].sort()])));
    for (const f of q.funds) {
      for (const [stufe, zaehler] of Object.entries(f.stages) as [keyof Stufen, Record<string, number>][]) {
        for (const [status, anzahl] of Object.entries(zaehler)) {
          expect(await listenZahl(stufe, f.fundId, status, als), `${stufe} ${status} ${f.fundId}`).toBe(anzahl);
        }
      }
    }
  });

  it("Fristen des Fonds im Quartal mit Fälligkeit und Erledigt-Stand aus den Zählern (Rückmeldung aus dem Bewertungstest)", async () => {
    const ohne = await quartal(ADMIN);
    expect(ohne.funds.every((f) => (f as unknown as { deadlines: unknown[] }).deadlines.length === 0)).toBe(true);
    await db.update(s.fonds).set({ quartalsfristen: { datenTage: 15, freigabeTage: 25, meldungTage: 40 } }).where(sql`${s.fonds.id} = ${F1}`);
    try {
      const q = await quartal(ADMIN);
      const eins = q.funds.find((f) => f.fundId === F1) as unknown as { deadlines: { step: string; dueOn: string; daysLeft: number; done: boolean | null }[] };
      expect(eins.deadlines.map(({ step, dueOn, done }) => ({ step, dueOn, done }))).toEqual([
        // Eine Abfrage ist noch offen, aber es gibt schon Bewertungen: die Datenfrist gilt als erledigt. Eine Bewertung ist noch Entwurf, der Meldelauf auch.
        { step: "data", dueOn: "2026-07-15", done: true },
        { step: "approval", dueOn: "2026-07-25", done: false },
        { step: "filing", dueOn: "2026-08-09", done: false },
      ]);
      expect(typeof eins.deadlines[0]!.daysLeft).toBe("number");
      // Ohne Bereich Meldewesen ist der Stand der Meldung unbekannt.
      const gemischtF1 = (await quartal(gemischt)).funds.find((f) => f.fundId === F1) as unknown as { deadlines: { step: string; done: boolean | null }[] };
      expect(gemischtF1.deadlines.find((d) => d.step === "filing")!.done).toBeNull();
    } finally {
      await db.update(s.fonds).set({ quartalsfristen: null }).where(sql`${s.fonds.id} = ${F1}`);
    }
  });

  it("ein späterer erledigter Schritt erledigt die früheren mit (Werte ohne Abfrage, Bewertungen freigegeben)", () => {
    expect(fristenErledigt({ requests: { open: 0, submitted: 0, confirmed: 0, revoked: 0 }, valuations: { draft: 0, approved: 11 }, filings: { draft: 1, reviewed: 0, approved: 0 } }))
      .toEqual({ daten: true, bewertung: true, freigabe: true, meldung: false });
    expect(fristenErledigt({ requests: { open: 2, submitted: 1, confirmed: 0, revoked: 0 }, valuations: { draft: 1, approved: 0 } }))
      .toEqual({ daten: true, bewertung: true, freigabe: false, meldung: null });
    expect(fristenErledigt({ requests: { open: 2, submitted: 1, confirmed: 0, revoked: 0 }, valuations: { draft: 0, approved: 0 } }))
      .toEqual({ daten: false, bewertung: false, freigabe: false, meldung: null });
  });

  it("Investor-Benutzer erhalten 403; ein Stichtag außerhalb eines Quartalsendes wird abgelehnt", async () => {
    expect((await holen(`/quarter?asOf=${Q}`, INVESTOR)).status).toBe(403);
    expect((await holen("/quarter?asOf=2026-06-29")).status).toBe(400);
  });

  it("ohne Stichtag das letzte Quartalsende bis heute", () => {
    expect(letztesQuartalsende("2026-12-10")).toBe("2026-09-30");
    expect(letztesQuartalsende("2026-12-31")).toBe("2026-12-31");
    expect(letztesQuartalsende("2026-01-15")).toBe("2025-12-31");
    expect(letztesQuartalsende("2026-03-31")).toBe("2026-03-31");
  });
});
