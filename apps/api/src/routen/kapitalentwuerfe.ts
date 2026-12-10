import { inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { benutzer, organisation, type Db, type kapitalbuchungEntwurf } from "@carraway/db";
import { pruefeFonds } from "../fonds-pruefung";
import { fondsAnApi } from "../fonds-vertrag";
import {
  aendereKapitalentwurf,
  benoetigteKapitalfreigaben,
  gibKapitalentwurfFrei,
  ladeKapitalentwuerfe,
  verwirfKapitalentwurf,
} from "../instrumente/kapitalentwurf";
import { betragEingabe, ladeFonds, optionalerText, schreibe } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { lese } from "../zeitlimit";

/**
 * Entwürfe von Kapitalbuchungen (Issue #611). Mount unter `/funds`. Lesen = betrachter, ändern und verwerfen = bearbeiter,
 * freigeben = freigeber (nur Menschen, andere Personen als die Urheber; mit zwei Freigaben zwei verschiedene).
 */

const fondsParam = z.object({ id: z.uuid() });
const entwurfParam = fondsParam.extend({ entwurfId: z.uuid() });
const listenAbfrage = z.object({ status: z.enum(["offen", "alle"]).default("offen") });
const verwurfEingabe = z.object({ grund: optionalerText(500) });
const aenderungEingabe = z.object({
  valuta: z.iso.date().optional(),
  faelligAm: z.iso.date().optional(),
  betrag: betragEingabe.optional(),
  bemerkung: optionalerText(1000),
});

type Entwurf = typeof kapitalbuchungEntwurf.$inferSelect;

/** Entwürfe mit Namen der beteiligten Personen und der geforderten Zahl an Freigaben. */
export async function entwurfAnsichten(tx: Pick<Tx, "select">, zeilen: Entwurf[], benoetigt: 1 | 2) {
  const ids = [...new Set(zeilen.flatMap((z) => [z.erstelltVon, ...z.freigaben.map((f) => f.von)]))].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const namen = new Map(ids.length ? (await tx.select({ id: benutzer.id, name: benutzer.name }).from(benutzer).where(inArray(benutzer.id, ids))).map((b) => [b.id, b.name]) : []);
  const orgIds = [...new Set(zeilen.flatMap((z) => z.pruefwerte.aufteilung.map((a) => a.organisationId)))];
  const investoren = new Map(orgIds.length ? (await tx.select({ id: organisation.id, name: organisation.name }).from(organisation).where(inArray(organisation.id, orgIds))).map((o) => [o.id, o.name]) : []);
  return zeilen.map((z) => ({
    id: z.id,
    fondsId: z.fondsId,
    art: z.art,
    status: z.status,
    bezugId: z.bezugId,
    eingabe: z.eingabe,
    valuta: z.valuta,
    betrag: z.betrag,
    /** Was die Freigebenden prüfen: Valuta, Betrag und Aufteilung je Investor; die letzte Freigabe bucht nur genau das. */
    pruefwerte: { ...z.pruefwerte, aufteilung: z.pruefwerte.aufteilung.map((a) => ({ ...a, investor: investoren.get(a.organisationId) ?? null })) },
    erstelltVon: z.erstelltVon,
    erstelltVonName: namen.get(z.erstelltVon) ?? null,
    entwurfUrheber: z.entwurfUrheber,
    freigaben: z.freigaben.map((f) => ({ ...f, name: namen.get(f.von) ?? null })),
    benoetigteFreigaben: benoetigt,
    ergebnisId: z.ergebnisId,
    freigegebenVon: z.freigegebenVon,
    freigegebenAm: z.freigegebenAm?.toISOString() ?? null,
    verworfenVon: z.verworfenVon,
    verworfenAm: z.verworfenAm?.toISOString() ?? null,
    verwurfGrund: z.verwurfGrund,
    erfasstAm: z.erfasstAm.toISOString(),
  }));
}

export async function entwurfAnsicht(tx: Pick<Tx, "select">, zeile: Entwurf, benoetigt: 1 | 2) {
  return (await entwurfAnsichten(tx, [zeile], benoetigt))[0]!;
}

export function kapitalentwurfRouten(db: Db) {
  return new Hono()
    .get("/:id/capital-drafts", pruefeFonds("param", fondsParam), pruefeFonds("query", listenAbfrage), async (c) => {
      const { id } = c.req.valid("param");
      const { status } = c.req.valid("query");
      const daten = await lese(db, async (tx) => {
        await ladeFonds(tx, id);
        const benoetigt = await benoetigteKapitalfreigaben(tx, id);
        return { benoetigteFreigaben: benoetigt, entwuerfe: await entwurfAnsichten(tx, await ladeKapitalentwuerfe(tx, id, { alle: status === "alle" }), benoetigt) };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    /** Freigabe: bei der letzten geforderten Freigabe wird gebucht (`gebucht: true`, `buchung` wie bisher die Buchungsroute), sonst nur festgehalten. */
    .post("/:id/capital-drafts/:draftId/approve", pruefeFonds("param", entwurfParam), async (c) => {
      const { id, entwurfId } = c.req.valid("param");
      const daten = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const { entwurf, buchung } = await gibKapitalentwurfFrei(tx, protokoll, id, entwurfId);
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)), gebucht: buchung !== null, buchung };
      });
      return c.json(fondsAnApi(daten), 201);
    })
    .post("/:id/capital-drafts/:draftId/discard", pruefeFonds("param", entwurfParam), pruefeFonds("json", verwurfEingabe), async (c) => {
      const { id, entwurfId } = c.req.valid("param");
      const { grund } = c.req.valid("json");
      const daten = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const entwurf = await verwirfKapitalentwurf(tx, protokoll, id, entwurfId, grund?.trim() || null);
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)) };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    .patch("/:id/capital-drafts/:draftId", pruefeFonds("param", entwurfParam), pruefeFonds("json", aenderungEingabe), async (c) => {
      const { id, entwurfId } = c.req.valid("param");
      const eingabe = c.req.valid("json");
      const daten = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const entwurf = await aendereKapitalentwurf(tx, protokoll, id, entwurfId, eingabe);
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)) };
      });
      return c.json(fondsAnApi(daten), 200);
    });
}
