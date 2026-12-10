import { eq } from "drizzle-orm";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { erstelleTestApp, legePersonAn, person } from "./hilfen-auth";
import { leeren, oeffneTestdb } from "./hilfen";
import { aufrufe, BANKVERBINDUNG, ID, json } from "./hilfen-instrumente";

/** Ausschüttungen nach Art und wieder abrufbare Beträge (Issue #614). Alle Daten sind erfunden. */

const { db, pool } = oeffneTestdb();
const { get, post } = aufrufe(erstelleTestApp(db, { speicher: { schreibe: async () => {}, lese: async () => new Uint8Array() } }));
const F = ID.fonds;

const erfasser = person("aa-erfasser", { rollen: { [F]: "bearbeiter" } });
const pruefer = person("aa-pruefer", { rollen: { [F]: "freigeber" } });

const fehler = async (antwort: Response) => (await json(antwort)).error.code as string;

/** Erfasst eine Buchung und gibt sie frei; liefert die Antwort der Freigabe (oder die der Erfassung bei Fehler). */
async function buche(koerper: Record<string, unknown>) {
  const erfasst = await post(`/funds/${F}/postings`, { kind: "fund_posting", ...koerper }, erfasser);
  if (erfasst.status !== 201) return erfasst;
  const entwurf = (await json(erfasst)).draft;
  return post(`/funds/${F}/capital-drafts/${entwurf.id}/approve`, undefined, pruefer);
}
const abruf = (valueDate: string, amount: string) => buche({ type: "capital_call", valueDate, dueDate: valueDate, amount });
const ausschuettung = (valueDate: string, amount: string, extra: Record<string, unknown> = {}) => buche({ type: "distribution", valueDate, amount, ...extra });
const konten = async () => (await json(await get(`/funds/${F}/capital-accounts?asOf=2025-12-31`))).konten as Record<string, unknown>[];

async function pdfText(antwort: Response) {
  const dokument = await getDocumentProxy(new Uint8Array(await antwort.arrayBuffer()));
  return (await extractText(dokument, { mergePages: true })).text.replace(/\s+/g, " ");
}

async function fonds(wiederabrufErlaubt: boolean) {
  await db.insert(s.fonds).values({ ...BANKVERBINDUNG, id: F, name: "Beispielfonds", kurzname: "BF", vintage: 2024, zeichnungskapital: "1000000", kapitalfreigaben: 1, wiederabrufErlaubt });
  await db.insert(s.organisation).values([{ id: ID.orgA, name: "Investor A", art: "investor" }, { id: ID.orgB, name: "Investor B", art: "investor" }]);
  await db.insert(s.fondsZeichnung).values([
    { fondsId: F, organisationId: ID.orgA, zusage: "600000", anteil: "0.6" },
    { fondsId: F, organisationId: ID.orgB, zusage: "400000", anteil: "0.4" },
  ]);
  for (const p of [erfasser, pruefer]) await legePersonAn(db, p);
}

beforeEach(async () => {
  await leeren(db);
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("Ausschüttung nach Art", () => {
  it("prüft Arten und Summe und zeigt die Aufteilung im Kapitalkonto", async () => {
    await fonds(false);
    expect((await abruf("2025-02-01", "500000")).status).toBe(201);
    const falsch = await ausschuettung("2025-06-01", "100000", { items: [{ type: "investment", amount: "100000" }] });
    expect(falsch.status).toBe(400);
    const summe = await ausschuettung("2025-06-01", "100000", { items: [{ type: "capital_return", amount: "60000" }, { type: "gain", amount: "30000" }] });
    expect(await fehler(summe)).toBe("breakdown_sum_mismatch");
    expect((await ausschuettung("2025-06-01", "100000.01", { items: [{ type: "capital_return", amount: "60000" }, { type: "gain", amount: "30000" }, { type: "income", amount: "10000.01" }] })).status).toBe(201);
    const [a, b] = await konten();
    // Je Investor ergeben die Arten genau seinen Anteil (größter Rest), A trägt 60 %.
    expect(a).toMatchObject({ investor: "Investor A", ausgeschuettet: "60000.01", ausschuettungsarten: [{ art: "kapitalrueckzahlung", betrag: "36000.00" }, { art: "gewinn", betrag: "18000.00" }, { art: "ertraege", betrag: "6000.01" }] });
    expect(b).toMatchObject({ ausgeschuettet: "40000.00", ausschuettungsarten: [{ art: "kapitalrueckzahlung", betrag: "24000.00" }, { art: "gewinn", betrag: "12000.00" }, { art: "ertraege", betrag: "4000.00" }] });
    expect(a!.offeneZusage).toBe("300000.00");
  });

  it("sperrt wieder abrufbare Beträge, wenn der Fonds keinen Wiederabruf erlaubt", async () => {
    await fonds(false);
    expect((await abruf("2025-02-01", "500000")).status).toBe(201);
    const antwort = await ausschuettung("2025-06-01", "100000", { recallableAmount: "50000" });
    expect(antwort.status).toBe(409);
    expect(await fehler(antwort)).toBe("recall_not_allowed");
  });
});

describe("Wieder abrufbare Ausschüttung", () => {
  it("erhöht offene Zusage und Abrufrahmen, Mitteilung und Auszug zeigen sie", async () => {
    await fonds(true);
    expect((await abruf("2025-02-01", "1000000")).status).toBe(201);
    expect(await fehler(await ausschuettung("2025-06-01", "300000", { recallableAmount: "300000.01" }))).toBe("recallable_amount_invalid");
    expect(await fehler(await abruf("2025-07-01", "1"))).toBe("call_exceeds_subscribed_capital");
    const gebucht = await json(await ausschuettung("2025-06-01", "300000", { recallableAmount: "200000", items: [{ type: "capital_return", amount: "200000" }, { type: "gain", amount: "100000" }] }));
    const [a, b] = await konten();
    expect(a).toMatchObject({ abgerufen: "600000.00", wiederabrufbar: "120000.00", offeneZusage: "120000.00" });
    expect(b).toMatchObject({ abgerufen: "400000.00", wiederabrufbar: "80000.00", offeneZusage: "80000.00" });

    // Mitteilung zur Ausschüttung: Aufteilung nach Art und wieder abrufbarer Anteil, offene Zusage danach
    const bewegungId = gebucht.posting.id as string;
    const vorschau = await post(`/funds/${F}/movements/${bewegungId}/notices/preview`, { language: "de", organizationId: ID.orgA });
    expect(vorschau.status).toBe(200);
    const text = await pdfText(vorschau);
    expect(text).toContain("Kapitalrückzahlung");
    expect(text).toContain("120.000,00");
    expect(text).toContain("Davon wieder abrufbar");

    // Kontoauszug: Aufteilung als eigene Zeilen
    const auszug = await pdfText(await get(`/funds/${F}/capital-accounts/statements?asOf=2025-12-31&organizationId=${ID.orgB}&language=en`));
    expect(auszug).toContain("Distributed: capital return");
    expect(auszug).toContain("80,000.00");
    expect(auszug).toContain("Of which recallable");

    // Der Rahmen wächst um den wieder abrufbaren Teil: 200.000 sind abrufbar, mehr nicht.
    expect(await fehler(await abruf("2025-09-01", "200000.01"))).toBe("call_exceeds_subscribed_capital");
    expect((await abruf("2025-09-01", "200000")).status).toBe(201);
    expect((await konten())[0]).toMatchObject({ offeneZusage: "0.00" });

    // Storno der Ausschüttung: erst, wenn der erneute Abruf storniert ist. Die Probebuchung beim Erfassen lehnt ihn schon ab.
    const [aus] = await db.select().from(s.fondsBewegung).where(eq(s.fondsBewegung.id, bewegungId));
    expect(aus!.wiederabrufbar).toBe("200000.00");
    const storno = await post(`/fund-movements/${bewegungId}/reverse`, { reason: "Erfassungsfehler", valueDate: "2025-10-01" }, erfasser);
    expect(storno.status).toBe(409);
    expect(await fehler(storno)).toBe("recallable_amount_already_called");
  });

  it("verteilt den wieder abrufbaren Teil so, dass die Summe genau dem Fondsbetrag entspricht", async () => {
    await db.insert(s.fonds).values({ ...BANKVERBINDUNG, id: F, name: "Beispielfonds", kurzname: "BF", vintage: 2024, zeichnungskapital: "300000", kapitalfreigaben: 1, wiederabrufErlaubt: true });
    await db.insert(s.organisation).values([ID.orgA, ID.orgB, ID.orgC].map((id, i) => ({ id, name: `Investor ${"ABC"[i]}`, art: "investor" as const })));
    await db.insert(s.fondsZeichnung).values([ID.orgA, ID.orgB, ID.orgC].map((organisationId) => ({ fondsId: F, organisationId, zusage: "100000", anteil: "0.333333" })));
    for (const p of [erfasser, pruefer]) await legePersonAn(db, p);
    expect((await abruf("2025-02-01", "300000")).status).toBe(201);
    expect((await ausschuettung("2025-06-01", "100.00", { recallableAmount: "50.00" })).status).toBe(201);
    const liste = await konten();
    const summe = liste.reduce((t, k) => t + Math.round(Number(k.wiederabrufbar) * 100), 0);
    expect(summe).toBe(5000);
    expect(liste.map((k) => k.wiederabrufbar).sort()).toEqual(["16.66", "16.67", "16.67"]);
  });
});
