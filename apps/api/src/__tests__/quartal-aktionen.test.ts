import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as s from "@carraway/db";
import { eq } from "drizzle-orm";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { erstelleTestApp, legePersonAn, person, type Testperson } from "./hilfen-auth";

/**
 * Sammelaktionen auf Quartal (Entscheidung 536): Die Sammelfreigabe der Bewertungen nutzt die Freigabe der Einzelbewertung. Vier-Augen: Wer einen
 * Entwurf angelegt hat, gibt ihn nicht frei (übersprungen); eine andere Person gibt frei; mit zwei verlangten Freigaben braucht es zwei verschiedene
 * Personen. Werte bestätigen schließt eingereichte Anfragen ab. Ergebnis je Datensatz. Alle Daten sind erfunden.
 */

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);
const F1 = "00000000-0000-4000-8000-0000000000a1";
const F2 = "00000000-0000-4000-8000-0000000000a2";
const Q = "2026-06-30";
const AUTORIN = person("sammel-autorin", { rollen: { [F1]: "freigeber", [F2]: "freigeber" } });
const ZWEITE = person("sammel-zweite", { rollen: { [F1]: "freigeber", [F2]: "freigeber" } });
const DRITTE = person("sammel-dritte", { rollen: { [F1]: "freigeber", [F2]: "freigeber" } });
const BETRACHTER = person("sammel-betrachter", { rollen: { [F1]: "betrachter" } });
const BEARBEITER = person("sammel-bearbeiter", { rollen: { [F1]: "bearbeiter" } });
const ids: Record<string, string> = {};

type Antwort = { results: { id: string; fundId: string; result: string; code: string | null }[]; done: number; partial: number; skipped: number };
async function aktion(pfad: string, als: Testperson): Promise<{ status: number; d: Antwort }> {
  const antwort = await t.requestApi(`/quarter/${pfad}`, { als, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asOf: Q }) });
  return { status: antwort.status, d: (await json(antwort)) as Antwort };
}
const status = async (id: string) => (await db.select({ status: s.bewertung.status, freigaben: s.bewertung.freigaben }).from(s.bewertung).where(eq(s.bewertung.id, id)))[0]!;

beforeEach(async () => {
  await leeren(db);
  await db.insert(s.fonds).values([
    { id: F1, name: "Sammelfonds Eins", kurzname: "SE1", vintage: 2024, zeichnungskapital: "10000000.00" },
    // Fonds Zwei verlangt zwei Freigaben je Bewertung.
    { id: F2, name: "Sammelfonds Zwei", kurzname: "SE2", vintage: 2025, zeichnungskapital: "10000000.00", bewertungsfreigaben: 2 },
  ]);
  const [org] = await db.insert(s.organisation).values({ name: "Kranich Mechanik GmbH", art: "unternehmen" }).returning();
  const [b1, b2] = await db.insert(s.beteiligung)
    .values([F1, F2].map((fondsId) => ({ fondsId, organisationId: org!.id, instrument: "offene_beteiligung" as const, erstinvestment: "2024-03-01" }))).returning();
  for (const p of [AUTORIN, ZWEITE, DRITTE, BETRACHTER, BEARBEITER]) ids[p.email] = await legePersonAn(db, p);
  const [e1] = await db.insert(s.bewertung).values({ beteiligungId: b1!.id, stichtag: Q, wert: "1100000.00", methode: "sonstige", status: "entwurf", erstelltVon: ids[AUTORIN.email]! }).returning();
  const [e2] = await db.insert(s.bewertung).values({ beteiligungId: b2!.id, stichtag: Q, wert: "1200000.00", methode: "sonstige", status: "entwurf", erstelltVon: ids[AUTORIN.email]! }).returning();
  ids.e1 = e1!.id;
  ids.e2 = e2!.id;
  const [a] = await db.insert(s.kennzahlAbfrage).values({ beteiligungId: b1!.id, periodeBeginn: "2026-04-01", periodeEnde: Q, faelligAm: "2026-07-31", status: "eingereicht", tokenHash: "sammel-a", tokenAblauf: new Date("2027-01-01"), erstelltVon: "test" }).returning();
  ids.abfrage = a!.id;
});
afterAll(async () => {
  await leeren(db);
  await pool.end();
});

describe("POST /quarter/approve-valuations: Vier-Augen", () => {
  it("die Autorin wird übersprungen; nichts ändert sich", async () => {
    const { status: code, d } = await aktion("approve-valuations", AUTORIN);
    expect(code).toBe(200);
    expect(d.results.map((r) => [r.id, r.result, r.code])).toEqual(expect.arrayContaining([[ids.e1, "skipped", "four_eyes_violated"], [ids.e2, "skipped", "four_eyes_violated"]]));
    expect((await status(ids.e1!)).status).toBe("entwurf");
  });

  it("eine zweite Person gibt frei; bei zwei verlangten Freigaben braucht es zwei verschiedene Personen", async () => {
    const erste = await aktion("approve-valuations", ZWEITE);
    expect(erste.d.results.find((r) => r.id === ids.e1)).toMatchObject({ result: "done" });
    expect(erste.d.results.find((r) => r.id === ids.e2)).toMatchObject({ result: "partial" });
    expect((await status(ids.e1!)).status).toBe("freigegeben");
    expect((await status(ids.e2!)).status).toBe("entwurf");
    // Dieselbe Person ein zweites Mal: übersprungen.
    const nochmal = await aktion("approve-valuations", ZWEITE);
    expect(nochmal.d.results).toEqual([expect.objectContaining({ id: ids.e2, result: "skipped", code: "four_eyes_violated" })]);
    // Eine dritte Person schließt die Freigabe ab.
    const dritte = await aktion("approve-valuations", DRITTE);
    expect(dritte.d.results).toEqual([expect.objectContaining({ id: ids.e2, result: "done" })]);
    const fertig = await status(ids.e2!);
    expect(fertig.status).toBe("freigegeben");
    expect((fertig.freigaben as { von: string }[]).map((f) => f.von).sort()).toEqual([ids[ZWEITE.email], ids[DRITTE.email]].sort());
  });

  it("ohne Freigaberecht 403; der Stichtag muss ein Quartalsende sein", async () => {
    expect((await aktion("approve-valuations", BETRACHTER)).status).toBe(403);
    const falsch = await t.requestApi("/quarter/approve-valuations", { als: ZWEITE, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asOf: "2026-06-29" }) });
    expect(falsch.status).toBe(400);
  });
});

describe("POST /quarter/confirm-values", () => {
  it("bestätigt eingereichte Anfragen zum Stichtag in Fonds mit Bearbeiterrecht", async () => {
    expect((await aktion("confirm-values", BETRACHTER)).status).toBe(403);
    const { status: code, d } = await aktion("confirm-values", BEARBEITER);
    expect(code).toBe(200);
    expect(d.results).toEqual([expect.objectContaining({ id: ids.abfrage, result: "done" })]);
    // Dieselbe Regel wie die Einzelaktion: ein zweiter Lauf findet die Anfrage nur, solange sie eingereicht ist, und bestätigt sie erneut ohne Fehler.
    const [a] = await db.select({ status: s.kennzahlAbfrage.status }).from(s.kennzahlAbfrage).where(eq(s.kennzahlAbfrage.id, ids.abfrage!));
    const einzeln = await t.requestApi(`/metrics/metric-requests/${ids.abfrage}/confirm`, { als: BEARBEITER, method: "POST" });
    expect(einzeln.status).toBe(a!.status === "eingereicht" ? 200 : 409);
  });
});
