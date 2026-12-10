import { pruefeFonds } from "../fonds-pruefung";
import { fondsAnApi } from "../fonds-vertrag";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { beteiligung, fondsBewegung, type Db } from "@carraway/db";
import { insDeutsche, insEnglische } from "../buchhaltung/abbildung";
import { buchhaltungsFehler } from "../buchhaltung/fehler";
import { Fachfehler } from "../fehler";
import { benoetigteKapitalfreigaben, legeKapitalentwurfAn } from "../instrumente/kapitalentwurf";
import { ladeKapitalstand } from "../instrumente/kapitalstand";
import { bucheVorgang } from "../instrumente/buchen";
import { ladeBewegungsaufteilung, ladeGebuchteBewegungsaufteilung, pruefeFondsbewegung } from "../instrumente/fondsbewegung";
import { pruefe } from "../pruefung";
import { betragEingabe, heute, idParam, ladeFonds, optionalerText, schreibe, textEingabe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { entwurfAnsicht } from "./kapitalentwuerfe";
import { pruefeNeueWerte } from "../felder/werte";
import { betragLokalEingabe, betragLokalMitVorzeichen, betragMitVorzeichen, vorgangFelder } from "./vorgaenge";

/**
 * Einheitliche Erfassung (Etappe 4b): `POST /funds/:id/postings` nimmt alle von Hand buchbaren Arten in einer typisierten Union.
 * Vorgänge einer Beteiligung laufen durch dieselbe Funktion wie `POST /investments/:id/transactions` (`bucheVorgang`). Abrufe und
 * Ausschüttungen des Fonds, Zahlungseingänge und Stornos entstehen als Entwurf und werden erst mit der Freigabe gebucht (Issue #611). Zinslauf, Wandlung, Verkauf und Insolvenz bleiben eigene Wege; ihr Ergebnis steht
 * im Journal (`GET /funds/:id/journal`).
 */

const valuta = z.iso.date();
const bemerkung = optionalerText(1000);
/** Abruf: Verwendung (Issue #612); Ausschüttung: Art (Issue #614). Welche Art zu welcher Bewegung passt, prüft `pruefeFondsbewegung`. */
const POSITIONSARTEN = {
  investment: "anlage", management_fee: "verwaltungsverguetung", fund_expense: "fondskosten", miscellaneous: "sonstiges",
  capital_return: "kapitalrueckzahlung", gain: "gewinn", income: "ertraege",
} as const;
type PositionApi = keyof typeof POSITIONSARTEN;
const positionDeutsch = (art: string) => (POSITIONSARTEN as Record<string, string>)[art] ?? art;

const fondsbewegungVorschau = z.object({ type: z.enum(["capital_call", "distribution"]), valueDate: valuta, dueDate: valuta.optional(), amount: betragEingabe });

const instrumentId = z.uuid().optional();
/** Finanzierungsrunde des Unternehmens; ohne Angabe die Runde des Instruments, `null` = keiner Runde. */
const rundeId = z.uuid().nullable().optional();

export const neueBuchung = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("commitment"), investmentId: z.uuid(), valueDate: valuta, amount: betragEingabe.optional(), localAmount: betragLokalEingabe, remark: bemerkung, instrumentId, roundId: rundeId, fields: vorgangFelder }),
  z.strictObject({ kind: z.literal("disbursement"), investmentId: z.uuid(), valueDate: valuta, amount: betragEingabe.optional(), localAmount: betragLokalEingabe, remark: bemerkung, instrumentId, roundId: rundeId, trancheId: z.uuid().optional(), fields: vorgangFelder }),
  z.object({ kind: z.literal("return_flow"), investmentId: z.uuid(), valueDate: valuta, amount: betragEingabe.optional(), localAmount: betragLokalEingabe, remark: bemerkung, instrumentId, roundId: rundeId, fields: vorgangFelder }),
  z.object({ kind: z.literal("repayment"), investmentId: z.uuid(), valueDate: valuta, amount: betragEingabe.optional(), localAmount: betragLokalEingabe, remark: bemerkung, instrumentId, roundId: rundeId, fields: vorgangFelder }),
  z.object({ kind: z.literal("interest_payment"), investmentId: z.uuid(), valueDate: valuta, amount: betragEingabe.optional(), localAmount: betragLokalEingabe, remark: bemerkung, instrumentId, roundId: rundeId, settledTransactionId: z.uuid().optional(), fields: vorgangFelder }),
  z.object({ kind: z.literal("dividend"), investmentId: z.uuid(), valueDate: valuta, amount: betragEingabe.optional(), localAmount: betragLokalEingabe, remark: bemerkung, instrumentId, roundId: rundeId, fields: vorgangFelder }),
  z.object({ kind: z.literal("impairment"), investmentId: z.uuid(), valueDate: valuta, amount: betragMitVorzeichen.optional(), localAmount: betragLokalMitVorzeichen, remark: bemerkung, instrumentId, roundId: rundeId, fields: vorgangFelder }),
  fondsbewegungVorschau.extend({
    kind: z.literal("fund_posting"),
    remark: bemerkung,
    /** Optionale Aufschlüsselung: Abruf nach Verwendung (Issue #612), Ausschüttung nach Art (Issue #614); die Summe muss den Betrag ergeben. */
    items: z.array(z.object({ type: z.enum(Object.keys(POSITIONSARTEN) as [PositionApi, ...PositionApi[]]), amount: betragEingabe })).min(1).max(10).optional(),
    /** Wieder abrufbarer Teil einer Ausschüttung (Issue #614), wenn der Fonds Wiederabruf erlaubt. */
    recallableAmount: betragEingabe.optional(),
  }),
]);

const zahlungsEingabe = z.object({ organisationId: z.uuid(), betrag: betragEingabe, valuta, belegreferenz: optionalerText(250) });
const zahlungsStorno = z.object({ zahlungId: z.uuid(), grund: textEingabe(500), valuta });
const stornoEingabe = z.object({ grund: textEingabe(500), valuta: z.iso.date().optional() });

/** Mount unter `/funds`. */
export function fondsBuchungRouten(db: Db) {
  return new Hono().onError(buchhaltungsFehler).get("/:id/fund-movements/preview", pruefe("param", idParam, { query: fondsbewegungVorschau }), pruefe("query", fondsbewegungVorschau), async (c) => {
    const { id } = c.req.valid("param");
    const eingabe = insDeutsche(c.req.valid("query"));
    const antwort = await lese(db, async (tx) => {
      const f = await ladeFonds(tx, id);
      const betrag = await pruefeFondsbewegung(tx, f, eingabe);
      return { ...eingabe, fondsId: f.id, betrag, waehrung: f.waehrung, ...await ladeBewegungsaufteilung(tx, f.id, betrag, eingabe.valuta) };
    });
    return c.json(insEnglische(antwort), 200);
  }).post("/:id/postings", pruefe("param", idParam), pruefe("json", neueBuchung), async (c) => {
    const { id } = c.req.valid("param");
    const roh = c.req.valid("json");
    const eingabe = insDeutsche(roh);
    if (eingabe.typ === "fondsbewegung") {
      // Die Positionsarten bildet diese Route selbst ab (die allgemeine Abbildung kennt sie nicht).
      const items = roh.kind === "fund_posting" ? roh.items : undefined;
      const zurueck = roh.kind === "fund_posting" ? roh.recallableAmount : undefined;
      const { typ: _typ, positionen: _positionen, recallableAmount: _r, ...rest } = eingabe as typeof eingabe & { positionen?: unknown; recallableAmount?: unknown };
      const bewegung = { ...rest, ...(items ? { positionen: items.map((p) => ({ art: positionDeutsch(p.type), betrag: p.amount })) } : {}), ...(zurueck ? { wiederabrufbar: zurueck } : {}) };
      const entwurf = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, id, { art: "fondsbewegung", eingabe: bewegung });
        return entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id));
      });
      return c.json({ kind: "fund_posting" as const, draft: fondsAnApi(entwurf) }, 201);
    }
    const { typ, beteiligungId, ...rest } = eingabe;
    const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
      await ladeFonds(tx, id);
      const [b] = await tx.select({ fondsId: beteiligung.fondsId }).from(beteiligung).where(eq(beteiligung.id, beteiligungId));
      if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
      if (b.fondsId !== id) throw new Fachfehler(409, "investment_not_in_fund", "The investment belongs to a different fund.");
      const { felder, ...vorgangRest } = rest;
      return bucheVorgang(tx, protokoll, beteiligungId, { art: typ, ...vorgangRest, felder: await pruefeNeueWerte(tx, c, "vorgang", felder) });
    });
    const { meilensteinId: _alterName, ...vorgang } = ergebnis.vorgang;
    return c.json(insEnglische({ typ, vorgang, buchwert: ergebnis.buchwert }), 201);
  });
}

/** Mount unter `/fund-movements`: Detail und Storno einer Fondsbewegung. */
export function fondsbewegungRouten(db: Db) {
  return new Hono().get("/:id", pruefeFonds("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const antwort = await lese(db, async (tx) => {
      const [bewegung] = await tx.select().from(fondsBewegung).where(eq(fondsBewegung.id, id));
      if (!bewegung) throw new Fachfehler(404, "fund_movement_not_found", "Fund movement not found.");
      const { fondsId, art, valuta, betrag, bemerkung, storniertBewegungId } = bewegung;
      const f = await ladeFonds(tx, fondsId);
      const [storno] = await tx.select({ id: fondsBewegung.id }).from(fondsBewegung).where(eq(fondsBewegung.storniertBewegungId, id));
      const aufteilung = await ladeGebuchteBewegungsaufteilung(tx, bewegung);
      return { id: bewegung.id, fondsId, art, valuta, faelligAm: art === "abruf" ? bewegung.faelligAm ?? valuta : null, betrag, bemerkung, storniertBewegungId, storniertDurchId: storno?.id ?? null, waehrung: f.waehrung, ...aufteilung };
    });
    return c.json(fondsAnApi(antwort), 200);
  }).get("/:id/payments", pruefeFonds("param", idParam), pruefeFonds("query", z.object({ stichtag: valuta.optional(), stand: z.iso.datetime({ offset: true }).optional() })), async (c) => {
    const { id } = c.req.valid("param");
    const { stichtag = heute(), stand } = c.req.valid("query");
    const daten = await lese(db, async (tx) => {
      const [b] = await tx.select().from(fondsBewegung).where(eq(fondsBewegung.id, id));
      if (!b) throw new Fachfehler(404, "call_not_found", "Capital call not found.");
      const kapital = await ladeKapitalstand(tx, b.fondsId, stichtag, stand, id);
      return { stichtag, faelligAm: b.faelligAm ?? b.valuta, positionen: kapital.positionen, zahlungen: kapital.zahlungen };
    });
    return c.json(fondsAnApi(daten), 200);
  }).post("/:id/payments", pruefeFonds("param", idParam), pruefeFonds("json", zahlungsEingabe), async (c) => {
    const { id } = c.req.valid("param");
    const eingabe = c.req.valid("json");
    return c.json(fondsAnApi(await schreibe(db, c, async (tx, protokoll) => {
      const fondsId = await fondsDerBewegung(tx, id, "call_not_found");
      const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, fondsId, { art: "lp_zahlung", bezugId: id, eingabe });
      return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, fondsId)) };
    })), 201);
  }).post("/:id/payments/reverse", pruefeFonds("param", idParam), pruefeFonds("json", zahlungsStorno), async (c) => {
    const { id } = c.req.valid("param");
    const eingabe = c.req.valid("json");
    return c.json(fondsAnApi(await schreibe(db, c, async (tx, protokoll) => {
      const fondsId = await fondsDerBewegung(tx, id, "call_not_found");
      const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, fondsId, { art: "lp_zahlung_storno", bezugId: eingabe.zahlungId, eingabe: { ...eingabe, bewegungId: id } });
      return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, fondsId)) };
    })), 201);
  }).post("/:id/reverse", pruefeFonds("param", idParam), pruefeFonds("json", stornoEingabe), async (c) => {
    const { id } = c.req.valid("param");
    const { grund, valuta: gewuenschteValuta } = c.req.valid("json");
    return c.json(fondsAnApi(await schreibe(db, c, async (tx, protokoll) => {
      const fondsId = await fondsDerBewegung(tx, id, "fund_movement_not_found");
      const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, fondsId, { art: "fondsbewegung_storno", bezugId: id, eingabe: { grund, valuta: gewuenschteValuta } });
      return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, fondsId)) };
    })), 201);
  });
}

async function fondsDerBewegung(tx: Tx, id: string, code: "call_not_found" | "fund_movement_not_found") {
  const [b] = await tx.select({ fondsId: fondsBewegung.fondsId }).from(fondsBewegung).where(eq(fondsBewegung.id, id));
  if (!b) throw new Fachfehler(404, code, code === "call_not_found" ? "Capital call not found." : "Fund movement not found.");
  return b.fondsId;
}
