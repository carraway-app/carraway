import { sendeBewertungWartet } from "../mail/benachrichtigung";
import { portfolioAnApi } from "../portfolio-vertrag";
import { pruefePortfolio } from "../portfolio-pruefung";
import { and, asc, desc, eq, gt, inArray, lt, lte, or, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { beteiligung, bewertung, bewertungMethode, bewertungsrunde, fonds, organisation, rundenVorschlag, type Db } from "@carraway/db";
import { Fachfehler, fehlerAntwort } from "../fehler";
import { aktuellerAkteur, hatRolle } from "../anmeldung/akteur";
import { ausstehendeFreigaben, ladeBewertungsarbeitsraum } from "../instrumente/bewertungsarbeitsraum";
import { ladeVorwerte } from "../instrumente/vorwert";
import { aendereEntwurf, benoetigteBewertungsfreigaben, gibBewertungFrei, legeEntwurfAn, ohneBogenKennzahlen, verwirfEntwurf, type BewertungZeile } from "../instrumente/bewertung";
import { schliesseRundeOhneEntwuerfe, sperreRunde } from "../instrumente/bewertungsstichtag";
import { gibRundeFrei, legeRundeAn, verwirfRunde, type Uebersprungen } from "../instrumente/bewertungsrunde";
import { wirksameBewertung } from "../kennzahlen/fonds";
import { pruefeStichtag } from "../instrumente/stichtag";
import { idParam, ladeFonds, MINDESTENS_EIN_FELD, mindestensEins, optionalerText, schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { darfFondsSehen, fondsSichtbar } from "../rechte/sichtbarkeit";
import { dekodiereCursor, seite, seitenFelder } from "../seitenweise";
import { bewertungIstFreigabebereit, ladeBewertungspruefung, pruefzeitraum } from "../instrumente/bewertungspruefung";
import { loeseBetrag } from "../waehrung/betrag";

/**
 * Bewertungen mit Freigabe und Bewertungsrunden. Die Routen sind in eigenen Exporten gebündelt; die zentrale
 * Berechtigungstabelle (`rechte/tabelle.ts`) ordnet sie ein:
 * - `beteiligungBewertungRouten` unter `/beteiligungen/:id` (anlegen, Verlauf)
 * - `bewertungRouten` unter `/bewertungen` (freigeben, verwerfen, lesen)
 * - `fondsBewertungRouten` unter `/fonds/:id` (Bewertungsrunde anlegen, Liste, Bewertungen eines Stichtags)
 * - `bewertungsrundeRouten` unter `/bewertungsrunden` (lesen, freigeben, verwerfen)
 */

const wertEingabe = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, "Expected an amount of zero or more with at most two decimal places");
/** Lokaler Wert (Etappe 21) in der lokalen Währung der Beteiligung; dann darf `wert` (Fondswährung) fehlen und kommt vom Kurs der Tabelle zum Stichtag. */
const wertLokalEingabe = wertEingabe.optional();
const neueBewertungSchema = z.object({
  stichtag: z.iso.date(),
  wert: wertEingabe.optional(),
  wertLokal: wertLokalEingabe,
  methode: z.enum(bewertungMethode.enumValues),
  begruendung: optionalerText(2000),
  grundlage: optionalerText(2000),
  /** Ein neu angelegter Entwurf bleibt in seiner (offenen) Runde, z. B. nach dem Verwerfen und Neuerfassen. */
  bewertungsrundeId: z.uuid().optional(),
});
const aenderungSchema = z
  .object({
    wert: wertEingabe.optional(),
    wertLokal: wertLokalEingabe,
    methode: z.enum(bewertungMethode.enumValues).optional(),
    begruendung: optionalerText(2000),
  })
  .refine(mindestensEins, MINDESTENS_EIN_FELD);
const rundeSchema = z.object({
  stichtag: z.iso.date(), vorschlag: z.enum(rundenVorschlag.enumValues),
  investmentIds: z.array(z.uuid()).min(1).max(500).optional(),
});
const memoParam = idParam.extend({ beteiligungId: z.uuid() });
const memoEingabe = z.object({
  notiz: z.string().trim().max(500),
  begruendung: z.string().trim().max(3000),
  nebenkosten: wertEingabe.nullable(),
});
const rundenListe = z.object({ stichtag: z.iso.date().optional() });

/** Alle Bewertungen einer Beteiligung samt Historie (auch Entwürfe und ersetzte), neueste Stichtage zuerst. */
const bewertungsAuswahl = z.object({ bewertungId: z.uuid().optional(), stichtag: z.iso.date().optional(), stand: z.iso.datetime({ offset: true }).optional() });
async function ladeBewertungen(tx: Tx, beteiligungId: string, auswahl: z.infer<typeof bewertungsAuswahl>) {
  const { bewertungId, stichtag, stand } = auswahl;
  const zeilen = await tx.select().from(bewertung).where(and(eq(bewertung.beteiligungId, beteiligungId),
    bewertungId ? eq(bewertung.id, bewertungId) : undefined, stichtag ? lte(bewertung.stichtag, stichtag) : undefined,
    stand ? wirksameBewertung("bewertung", stand) : undefined)).orderBy(desc(bewertung.stichtag), desc(bewertung.erfasstAm), asc(bewertung.id));
  return stand ? zeilen.map((z) => ({ ...z, status: "freigegeben" as const, ersetztAm: null })) : zeilen;
}

function lesbarerBogen<T extends BewertungZeile>(c: Context, fondsId: string, z: T): T {
  return darfFondsSehen(c, fondsId, "kennzahlen") ? z : ohneBogenKennzahlen(z);
}

async function einzelneBewertung(db: Db, c: Context, z: BewertungZeile) {
  if (!z.bogen) return z;
  const [b] = await lese(db, (tx) => tx.select({ fondsId: beteiligung.fondsId }).from(beteiligung).where(eq(beteiligung.id, z.beteiligungId)));
  return b ? lesbarerBogen(c, b.fondsId, z) : ohneBogenKennzahlen(z);
}

export function beteiligungBewertungRouten(db: Db) {
  return new Hono()
    /** Legt eine Bewertung als Entwurf an. Gibt es zum Stichtag schon eine freigegebene, ersetzt der Entwurf sie bei der Freigabe. */
    .post("/valuations", pruefePortfolio("param", idParam), pruefePortfolio("json", neueBewertungSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        const [b] = await tx.select().from(beteiligung).where(eq(beteiligung.id, id));
        if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
        await pruefeStichtag(tx, b.fondsId, e.stichtag);
        const { wertLokal, wert: _w, ...rest } = e;
        const betrag = await loeseBetrag(tx, b, { betrag: e.wert, betragLokal: wertLokal, datum: e.stichtag, feld: "wert" });
        const r = await legeEntwurfAn(tx, protokoll, id, { ...rest, wert: betrag.fonds, lokal: betrag.betragLokal === null ? null : { wertLokal: betrag.betragLokal, kurs: betrag.kurs!, kursId: betrag.kursId } });
        if (c.get("mail") && await bewertungIstFreigabebereit(tx, b, r.bewertung)) {
          await sendeBewertungWartet(tx, protokoll, c.get("mail"), { ...r.bewertung, fondsId: b.fondsId });
        }
        return { bewertung: r.bewertung, ersetzt: r.ersetzt ? lesbarerBogen(c, b.fondsId, r.ersetzt) : null };
      });
      return c.json(portfolioAnApi(ergebnis), 201);
    })
    .get("/valuations", pruefePortfolio("param", idParam), pruefePortfolio("query", bewertungsAuswahl), async (c) => {
      const { id } = c.req.valid("param");
      const daten = await lese(db, async (tx) => {
        const [b] = await tx.select({ fondsId: beteiligung.fondsId }).from(beteiligung).where(eq(beteiligung.id, id));
        if (!b) return null;
        const bewertungsfreigaben = await benoetigteBewertungsfreigaben(tx, b.fondsId);
        const zeilen = await ladeBewertungen(tx, id, c.req.valid("query"));
        const vorwerte = await ladeVorwerte(tx, zeilen);
        return zeilen.map((w) => ({ ...lesbarerBogen(c, b.fondsId, w), bewertungsfreigaben, vorwert: vorwerte.get(w.id) ?? null }));
      });
      if (!daten) return fehlerAntwort(c, 404, "investment_not_found", "Investment not found.");
      return c.json(portfolioAnApi({ daten }), 200);
    });
}

/** Fondsübergreifende Übersicht: Filter Fonds und „nur mit offenen Entwürfen“, seitenweise (Sortierwerte Stichtag, Fondsname, Fonds). */
const BEWERTUNG_CURSOR = ["datum", "text", "uuid"] as const;
const uebergreifendAbfrage = z.object({ fondsId: z.uuid().optional(), stichtag: z.iso.date().optional(), status: z.enum(["offen"]).optional(), ...seitenFelder(BEWERTUNG_CURSOR) });
const UEBERGREIFEND_SEITE = 50;

export function bewertungRouten(db: Db) {
  return new Hono()
    /**
     * Bewertungen zum Stichtag über alle Fonds, an denen die Person den Bereich Portfolio hat (Entscheidung 530): je Fonds und Stichtag die Zahl der
     * Bewertungen, offenen Entwürfe und Freigaben, neueste Stichtage zuerst. Nur lesen; Freigaben und Sammelaktionen bleiben auf der Seite je Fonds.
     * Die erste Seite nennt zusätzlich die Entwürfe, die auf eine Freigabe der Person warten (wie die Portfolioübersicht).
     */
    .get("/", pruefePortfolio("query", uebergreifendAbfrage), async (c) => {
      const { fondsId, stichtag, status, limit = UEBERGREIFEND_SEITE, cursor } = c.req.valid("query");
      const nach = cursor ? dekodiereCursor(cursor, BEWERTUNG_CURSOR) : null;
      const daten = await lese(db, async (tx) => {
        const zeilen = await tx
          .select({
            fondsId: beteiligung.fondsId,
            fondsName: fonds.name,
            kurzname: fonds.kurzname,
            stichtag: bewertung.stichtag,
            anzahl: sql<number>`count(*)::int`,
            entwuerfe: sql<number>`(count(*) FILTER (WHERE ${bewertung.status} = 'entwurf'))::int`,
            freigegeben: sql<number>`(count(*) FILTER (WHERE ${bewertung.status} = 'freigegeben'))::int`,
          })
          .from(bewertung)
          .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
          .innerJoin(fonds, eq(fonds.id, beteiligung.fondsId))
          .where(and(
            inArray(bewertung.status, ["entwurf", "freigegeben"]),
            fondsSichtbar(c, beteiligung.fondsId, "portfolio"),
            fondsId ? eq(beteiligung.fondsId, fondsId) : undefined,
            stichtag ? eq(bewertung.stichtag, stichtag) : undefined,
            // Hinter der letzten Zeile der vorigen Seite: älterer Stichtag, sonst gleicher Stichtag und später im Alphabet.
            nach ? or(lt(bewertung.stichtag, nach[0]!), and(eq(bewertung.stichtag, nach[0]!), or(gt(fonds.name, nach[1]!), and(eq(fonds.name, nach[1]!), gt(beteiligung.fondsId, nach[2]!))))) : undefined,
          ))
          .groupBy(beteiligung.fondsId, fonds.name, fonds.kurzname, bewertung.stichtag)
          .having(status === "offen" ? sql`count(*) FILTER (WHERE ${bewertung.status} = 'entwurf') > 0` : undefined)
          .orderBy(desc(bewertung.stichtag), asc(fonds.name), asc(beteiligung.fondsId))
          .limit(limit + 1);
        const ergebnis = seite(zeilen, limit, (z) => [z.stichtag, z.fondsName, z.fondsId]);
        // Freigaben für die Person nur auf der ersten Seite und nur aus sichtbaren Fonds (dieselbe Prüfung wie auf der Seite je Fonds).
        const pendingValuations = nach ? [] : await ausstehendeFreigaben(tx, aktuellerAkteur(c), fondsId);
        return { ...ergebnis, pendingValuations };
      });
      return c.json(portfolioAnApi(daten), 200);
    })
    .get("/:id", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const zeile = await lese(db, async (tx) => (await tx.select().from(bewertung).where(eq(bewertung.id, id)))[0] ?? null);
      if (!zeile) return fehlerAntwort(c, 404, "valuation_not_found", "Valuation not found.");
      return c.json(portfolioAnApi(await einzelneBewertung(db, c, zeile)), 200);
    })
    /** Ändert einen offenen Entwurf (Wert, Methode, Begründung); der ändernden Person gehört er danach für die Vier-Augen-Prüfung. */
    .patch("/:id", pruefePortfolio("param", idParam), pruefePortfolio("json", aenderungSchema), async (c) => {
      const { id } = c.req.valid("param");
      const e = c.req.valid("json");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const { wertLokal, ...rest } = e;
        if (wertLokal === undefined) return aendereEntwurf(tx, protokoll, id, rest);
        const [vorher] = await tx.select({ beteiligungId: bewertung.beteiligungId, stichtag: bewertung.stichtag }).from(bewertung).where(eq(bewertung.id, id));
        if (!vorher) throw new Fachfehler(404, "valuation_not_found", "Valuation not found.");
        const [b] = await tx.select().from(beteiligung).where(eq(beteiligung.id, vorher.beteiligungId));
        const betrag = await loeseBetrag(tx, b!, { betrag: e.wert, betragLokal: wertLokal, datum: vorher.stichtag, feld: "wert" });
        return aendereEntwurf(tx, protokoll, id, { ...rest, wert: betrag.fonds, lokal: { wertLokal: betrag.betragLokal!, kurs: betrag.kurs!, kursId: betrag.kursId } });
      });
      return c.json(portfolioAnApi(await einzelneBewertung(db, c, nachher)), 200);
    })
    /** Gibt einen Entwurf frei. Vier-Augen: eine andere angemeldete Person als der Ersteller. */
    .post("/:id/approve", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, (tx, protokoll) => gibBewertungFrei(tx, protokoll, id));
      return c.json(portfolioAnApi(await einzelneBewertung(db, c, nachher)), 200);
    })
    .post("/:id/discard", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, async (tx, protokoll) => {
        const [b] = await tx.select({ fondsId: beteiligung.fondsId }).from(bewertung)
          .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId)).where(eq(bewertung.id, id));
        if (!b) throw new Fachfehler(404, "valuation_not_found", "Valuation not found.");
        const verworfen = await verwirfEntwurf(tx, protokoll, id, false, !hatRolle(aktuellerAkteur(c), b.fondsId, "freigeber", "portfolio"));
        // Für freie Werte kann anschließend ein Ersatzentwurf explizit derselben Runde zugeordnet werden.
        if (verworfen.bogen) await schliesseRundeOhneEntwuerfe(tx, protokoll, verworfen.bewertungsrundeId, true);
        return verworfen;
      });
      return c.json(portfolioAnApi(await einzelneBewertung(db, c, nachher)), 200);
    });
}

export function fondsBewertungRouten(db: Db) {
  const arbeitsraumSchema = z.object({ asOfDate: z.iso.date() });
  return new Hono()
    .get("/valuation-workspace", pruefePortfolio("param", idParam, { query: arbeitsraumSchema }), pruefePortfolio("query", arbeitsraumSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { asOfDate } = c.req.valid("query");
      const sicht = { kennzahlen: darfFondsSehen(c, id, "kennzahlen"), meldewesen: darfFondsSehen(c, id, "meldewesen") };
      const daten = await lese(db, (tx) => ladeBewertungsarbeitsraum(tx, id, asOfDate, sicht));
      return c.json(portfolioAnApi(daten), 200);
    })
    /** Entwürfe für alle aktiven Beteiligungen ohne Bewertung zum Stichtag, gebündelt in einer Runde. */
    .post("/valuation-rounds", pruefePortfolio("param", idParam), pruefePortfolio("json", rundeSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { stichtag, vorschlag, investmentIds } = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        await pruefeStichtag(tx, id, stichtag);
        const ergebnis = await legeRundeAn(tx, protokoll, id, stichtag, vorschlag, investmentIds);
        if (c.get("mail") && ergebnis.bewertungen.length) {
          const bestand = await tx.select().from(beteiligung).where(inArray(beteiligung.id, ergebnis.bewertungen.map((e) => e.beteiligungId)));
          for (const e of ergebnis.bewertungen) {
            const b = bestand.find((b) => b.id === e.beteiligungId)!;
            if (await bewertungIstFreigabebereit(tx, b, e)) await sendeBewertungWartet(tx, protokoll, c.get("mail"), { ...e, fondsId: id });
          }
        }
        return ergebnis;
      });
      return c.json(portfolioAnApi(ergebnis), 201);
    })
    .get("/valuation-rounds", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const snapshot = await lese(db, async (tx) => {
        const daten = await tx.select().from(bewertungsrunde).where(eq(bewertungsrunde.fondsId, id)).orderBy(desc(bewertungsrunde.stichtag), desc(bewertungsrunde.erstelltAm));
        const pendingValuations = await ausstehendeFreigaben(tx, aktuellerAkteur(c), id);
        return { daten, pendingValuations };
      });
      return c.json(portfolioAnApi(snapshot), 200);
    })
    /** Bewertungen eines Fonds zu einem Stichtag mit Organisation und Status (Grundlage der Freigabeansicht). */
    .get("/valuations", pruefePortfolio("param", idParam, { query: rundenListe }), pruefePortfolio("query", rundenListe), async (c) => {
      const { id } = c.req.valid("param");
      const { stichtag } = c.req.valid("query");
      const daten = await lese(db, (tx) =>
        tx
          .select({ b: bewertung, organisation: organisation.name })
          .from(bewertung)
          .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
          .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
          .where(and(eq(beteiligung.fondsId, id), stichtag ? eq(bewertung.stichtag, stichtag) : undefined))
          .orderBy(desc(bewertung.stichtag), asc(organisation.name), asc(bewertung.erfasstAm), asc(bewertung.id)),
      );
      return c.json(portfolioAnApi({ daten: daten.map((z) => ({ ...lesbarerBogen(c, id, z.b), organisation: z.organisation })) }), 200);
    });
}

export function bewertungsrundeRouten(db: Db) {
  return new Hono()
    .get("/:id", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const ergebnis = await lese(db, async (tx) => {
        const [runde] = await tx.select().from(bewertungsrunde).where(eq(bewertungsrunde.id, id));
        if (!runde) return null;
        const zeilen = await tx
          .select({ b: bewertung, organisation: organisation.name, organisationId: organisation.id })
          .from(bewertung)
          .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
          .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
          .where(eq(bewertung.bewertungsrundeId, id))
          .orderBy(asc(organisation.name), asc(bewertung.id));
        const [f] = await tx.select({ bewertungsfreigaben: fonds.bewertungsfreigaben }).from(fonds).where(eq(fonds.id, runde.fondsId));
        const vorwerte = await ladeVorwerte(tx, zeilen.map((z) => z.b));
        return { runde, bewertungen: zeilen.map((z) => ({ ...lesbarerBogen(c, runde.fondsId, z.b), vorwert: vorwerte.get(z.b.id) ?? null, organisation: z.organisation, organisationId: z.organisationId, bewertungsfreigaben: f?.bewertungsfreigaben ?? 1 })),
          uebersprungen: runde.uebersprungen as Uebersprungen[], pruefung: await ladeBewertungspruefung(tx, runde) };
      });
      if (!ergebnis) return fehlerAntwort(c, 404, "valuation_round_not_found", "Valuation round not found.");
      return c.json(portfolioAnApi(ergebnis), 200);
    })
    .put("/:id/memos/:investmentId", pruefePortfolio("param", memoParam), pruefePortfolio("json", memoEingabe), async (c) => {
      const { id, beteiligungId: investmentId } = c.req.valid("param");
      const e = c.req.valid("json");
      const neu = await schreibe(db, c, async (tx, protokoll) => {
        const runde = await sperreRunde(tx, id);
        if (runde.status !== "entwurf" || !pruefzeitraum(runde.stichtag)) {
          throw new Fachfehler(409, "valuation_round_memo_closed", "Memos can be edited in an open half-year or year-end round.");
        }
        const [b] = await tx.select().from(beteiligung)
          .where(and(eq(beteiligung.id, investmentId), eq(beteiligung.fondsId, runde.fondsId), lte(beteiligung.erstinvestment, runde.stichtag)));
        if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
        const mail = c.get("mail");
        const [entwurf] = mail ? await tx.select().from(bewertung)
          .where(and(eq(bewertung.bewertungsrundeId, id), eq(bewertung.beteiligungId, b.id), eq(bewertung.status, "entwurf")))
          .orderBy(asc(bewertung.ereignisbewertung), desc(bewertung.erfasstAm)).limit(1) : [];
        const bereit = entwurf ? await bewertungIstFreigabebereit(tx, b, entwurf) : false;
        const kurzMemos = { ...runde.kurzMemos, [investmentId]: e };
        await tx.update(bewertungsrunde).set({ kurzMemos }).where(eq(bewertungsrunde.id, id));
        await protokoll("aendern", "bewertungsrunde", id, { beteiligungId: investmentId, memo: runde.kurzMemos[investmentId] ?? null }, { beteiligungId: investmentId, memo: e });
        if (entwurf && !bereit && await bewertungIstFreigabebereit(tx, b, entwurf)) {
          await sendeBewertungWartet(tx, protokoll, mail, { ...entwurf, fondsId: b.fondsId });
        }
        return e;
      });
      return c.json(portfolioAnApi(neu), 200);
    })
    /** Gibt alle offenen Entwürfe der Runde gemeinsam frei (anderer Akteur als der Ersteller der Runde). */
    .post("/:id/approve", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const ergebnis = await schreibe(db, c, (tx, protokoll) => gibRundeFrei(tx, protokoll, id));
      return c.json(portfolioAnApi(ergebnis), 200);
    })
    .post("/:id/discard", pruefePortfolio("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const nachher = await schreibe(db, c, (tx, protokoll) => verwirfRunde(tx, protokoll, id));
      return c.json(portfolioAnApi(nachher), 200);
    });
}
