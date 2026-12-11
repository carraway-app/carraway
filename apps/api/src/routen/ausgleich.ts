import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql, lte } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { erzeugeAusgleichMitteilung, type AusgleichsMitteilungsDaten, type Sprache } from "@carraway/berichte";
import { fondsAusgleich, fondsAusgleichAnteil, fondsAusgleichMitteilung, fondsBewegung, fondsClosing, fondsKosten, type Db } from "@carraway/db";
import { Decimal, ZINSMETHODEN, zeitanteil } from "@carraway/rechenkern";
import { erstelleStandardSpeicher, sha256, type Speicher } from "../berichte/speicher";
import { dispositionKopf } from "../dokumente/typ";
import { Fachfehler } from "../fehler";
import { pruefeFonds } from "../fonds-pruefung";
import { fondsAnApi } from "../fonds-vertrag";
import { verlangeAnderenAkteur } from "../instrumente/bewertung";
import { benoetigteKapitalfreigaben, legeKapitalentwurfAn, urheberDerBuchung } from "../instrumente/kapitalentwurf";
import { ladeVerteilungsgrundlagen } from "../instrumente/lp-verteilung";
import { ladeAusgleiche, rechneAusgleich } from "../kapital/ausgleich";
import { idParam, ladeFonds, optionalerText, protokolliereLesen, schreibe, textEingabe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { entwurfAnsicht } from "./kapitalentwuerfe";

/**
 * Ausgleich bei weiteren Closings (Issue #615). Mount unter `/funds`, Bereich Finanzen.
 * Lesen und Vorschau der Mitteilungen = betrachter; Vorschau der Rechnung, Erfassen und Storno = bearbeiter (beides entsteht als Entwurf
 * und bucht erst mit der Vier-Augen-Freigabe unter `/capital-drafts`); Freigabe der Mitteilungen = freigeber, nicht die Urheber des Entwurfs.
 */

const datum = z.iso.date();
const satz = z.string().regex(/^0?\.\d{1,6}$/, "Rate as a fraction with at most six decimal places, e.g. 0.04").refine((w) => Number(w) > 0, "Rate must be greater than zero");
const ausgleichEingabe = z.object({
  closingId: z.uuid(),
  valuta: datum,
  zinsvorgabe: z.object({
    satz,
    methode: z.enum(ZINSMETHODEN),
    ab: datum.optional(),
    bis: datum,
    basis: z.enum(["abrufe", "abrufe_und_kosten"]).default("abrufe"),
  }).optional(),
  bemerkung: optionalerText(1000),
});
const ausgleichParam = idParam.extend({ ausgleichId: z.uuid() });
const stornoEingabe = z.object({ grund: textEingabe(500), valuta: datum.optional() });
const vorschauEingabe = z.object({ sprache: z.enum(["de", "en"]).default("de"), organisationId: z.uuid().optional() });
const freigabeEingabe = z.object({ sprache: z.enum(["de", "en"]).default("de") });
const schnittAbfrage = z.object({ stichtag: datum, stand: z.iso.datetime({ offset: true }) });

const slug = (text: string) => text.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";
const NAME: Record<Sprache, string> = { de: "ausgleich", en: "equalization" };

type Fonds = Awaited<ReturnType<typeof ladeFonds>>;

/** Mitteilungsdaten je Investor aus dem gebuchten Ausgleich (Anteile, Posten, Zusagen am Wirksamkeitsdatum). */
async function baueAusgleichsMitteilungen(tx: Tx, fonds: Fonds, ausgleichId: string, erstelltAm: Date) {
  const [a] = await tx.select().from(fondsAusgleich).where(and(eq(fondsAusgleich.id, ausgleichId), eq(fondsAusgleich.fondsId, fonds.id)));
  if (!a) throw new Fachfehler(404, "equalization_not_found", "Equalization not found.");
  const [storno] = await tx.select({ id: fondsAusgleich.id }).from(fondsAusgleich).where(eq(fondsAusgleich.storniertAusgleichId, ausgleichId)).limit(1);
  if (a.storniertAusgleichId || storno) throw new Fachfehler(409, "already_reversed", "There are no notices for a reversed equalization (or for its reversal).");
  const [closing] = await tx.select().from(fondsClosing).where(eq(fondsClosing.id, a.closingId));
  if (!closing) throw new Error("Closing des Ausgleichs fehlt");
  const anteile = await tx.select().from(fondsAusgleichAnteil).where(eq(fondsAusgleichAnteil.ausgleichId, ausgleichId));
  const ids = [...new Set(anteile.map((x) => x.postenId))];
  const posten = new Map<string, { valuta: string; betrag: string }>();
  if (ids.length) {
    for (const b of await tx.select({ id: fondsBewegung.id, valuta: fondsBewegung.valuta, betrag: fondsBewegung.betrag }).from(fondsBewegung).where(inArray(fondsBewegung.id, ids))) posten.set(b.id, b);
    for (const k of await tx.select({ id: fondsKosten.id, valuta: fondsKosten.valuta, betrag: fondsKosten.betrag }).from(fondsKosten).where(inArray(fondsKosten.id, ids))) posten.set(k.id, k);
  }
  const zinsAngaben = a.zinsSatz !== null && a.zinsMethode && a.zinsBis ? { satz: new Decimal(a.zinsSatz).toString(), methode: a.zinsMethode, ab: a.zinsAb, bis: a.zinsBis } : null;
  // Zinsformel je Posten wie im Rechenkern: Zeitanteil ab Valuta des Postens (oder dem späteren Zinsbeginn) bis Zinsende mal Satz.
  const formel = (art: "abruf" | "kosten", valuta: string) => {
    if (!zinsAngaben || (art === "kosten" && a.zinsBasis !== "abrufe_und_kosten")) return null;
    const beginn = zinsAngaben.ab && zinsAngaben.ab > valuta ? zinsAngaben.ab : valuta;
    return `${zeitanteil(beginn, zinsAngaben.bis, zinsAngaben.methode as (typeof ZINSMETHODEN)[number]).formel} × ${zinsAngaben.satz}`;
  };
  const nach = (await ladeVerteilungsgrundlagen(tx, fonds.id)).zum(closing.wirksamAm);
  const gesamt = nach.gewichte.reduce((s, g) => s.plus(g), new Decimal(0));
  const ergebnis = [];
  for (const [i, z] of nach.zeichnungen.entries()) {
    const eigene = anteile.filter((x) => x.organisationId === z.organisationId)
      .map((x) => ({ ...x, ...posten.get(x.postenId)!, eigen: x.betrag }))
      .sort((p, q) => (p.valuta < q.valuta ? -1 : p.valuta > q.valuta ? 1 : p.postenId < q.postenId ? -1 : 1));
    if (eigene.length === 0) continue;
    const summe = (f: (x: (typeof eigene)[number]) => string | Decimal) => eigene.reduce((s, x) => s.plus(f(x)), new Decimal(0));
    const kapital = summe((x) => (x.postenArt === "abruf" ? x.eigen : "0"));
    const kosten = summe((x) => (x.postenArt === "kosten" ? x.eigen : "0"));
    const zins = summe((x) => x.zins);
    const zahlung = kapital.plus(zins);
    const daten: AusgleichsMitteilungsDaten = {
      fonds: { name: fonds.name, kurzname: fonds.kurzname, waehrung: fonds.waehrung },
      investor: z.investor,
      valuta: a.valuta,
      wirksamAm: closing.wirksamAm,
      zusage: new Decimal(nach.gewichte[i]!).toFixed(2),
      anteil: gesamt.isZero() ? "0" : new Decimal(nach.gewichte[i]!).div(gesamt).toString(),
      kapital: kapital.toFixed(2),
      kosten: kosten.toFixed(2),
      zins: zins.toFixed(2),
      zahlung: zahlung.toFixed(2),
      zinsAngaben,
      posten: eigene.map((x) => { const art = x.postenArt as "abruf" | "kosten"; return { art, valuta: x.valuta, betrag: x.betrag, differenz: x.eigen, zins: x.zins, zinsFormel: formel(art, x.valuta) }; }),
      referenz: `${fonds.kurzname} / AG / ${a.valuta} / ${a.id.slice(0, 8).toUpperCase()}`,
      bank: fonds.bankIban && fonds.bankKontoinhaber ? { kontoinhaber: fonds.bankKontoinhaber, bank: fonds.bankName, iban: fonds.bankIban, bic: fonds.bankBic } : null,
      anschrift: fonds.anschrift,
      erstelltAm: erstelltAm.toISOString(),
    };
    ergebnis.push({ zeichnung: z, zahlung: zahlung.toFixed(2), daten });
  }
  if (ergebnis.some((e) => new Decimal(e.zahlung).greaterThan(0)) && (!fonds.bankIban || !fonds.bankKontoinhaber)) {
    throw new Fachfehler(409, "fund_bank_details_missing", "Enter the fund's bank details (account holder and IBAN) before approving notices with payments.");
  }
  return { ausgleich: a, mitteilungen: ergebnis };
}

export function ausgleichRouten(db: Db, speicher: Speicher = erstelleStandardSpeicher()) {
  return new Hono()
    /** Closings des Fonds mit ihren Ausgleichen (gebucht, storniert, Mitteilungen) und ob ein neuer Ausgleich möglich ist. */
    .get("/:id/equalizations", pruefeFonds("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const daten = await lese(db, async (tx) => {
        const f = await ladeFonds(tx, id);
        return { waehrung: f.waehrung, closings: await ladeAusgleiche(tx as unknown as Tx, id) };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    /** Rechnung des Ausgleichs mit Rechenweg, ohne zu buchen. */
    .post("/:id/equalizations/preview", pruefeFonds("param", idParam), pruefeFonds("json", ausgleichEingabe), async (c) => {
      const { id } = c.req.valid("param");
      const eingabe = c.req.valid("json");
      const daten = await lese(db, async (tx) => {
        const f = await ladeFonds(tx, id);
        return { ...(await rechneAusgleich(tx as unknown as Tx, id, eingabe)), waehrung: f.waehrung };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    /** Erfasst den Ausgleich als Entwurf; gebucht wird mit der Freigabe. */
    .post("/:id/equalizations", pruefeFonds("param", idParam), pruefeFonds("json", ausgleichEingabe), async (c) => {
      const { id } = c.req.valid("param");
      const eingabe = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, id, { art: "fonds_ausgleich", bezugId: eingabe.closingId, eingabe });
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)) };
      });
      return c.json(fondsAnApi(ergebnis), 201);
    })
    /** Storno eines Ausgleichs als Entwurf (Gegenbuchung mit der Freigabe). */
    .post("/:id/equalizations/:equalizationId/reverse", pruefeFonds("param", ausgleichParam), pruefeFonds("json", stornoEingabe), async (c) => {
      const { id, ausgleichId } = c.req.valid("param");
      const { grund, valuta } = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const [a] = await tx.select({ id: fondsAusgleich.id }).from(fondsAusgleich).where(and(eq(fondsAusgleich.id, ausgleichId), eq(fondsAusgleich.fondsId, id)));
        if (!a) throw new Fachfehler(404, "equalization_not_found", "Equalization not found.");
        const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, id, { art: "fonds_ausgleich_storno", bezugId: ausgleichId, eingabe: { grund, valuta } });
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)) };
      });
      return c.json(fondsAnApi(ergebnis), 201);
    })
    /** Vorschau der Mitteilung eines Investors als PDF mit Wasserzeichen; speichert nichts. */
    .post("/:id/equalizations/:equalizationId/notices/preview", pruefeFonds("param", ausgleichParam), pruefeFonds("json", vorschauEingabe), async (c) => {
      const { id, ausgleichId } = c.req.valid("param");
      const { sprache, organisationId } = c.req.valid("json");
      const { bytes, dateiName } = await lese(db, async (tx) => {
        const fonds = await ladeFonds(tx, id);
        const { ausgleich, mitteilungen } = await baueAusgleichsMitteilungen(tx as unknown as Tx, fonds, ausgleichId, new Date());
        const gewaehlt = organisationId ? mitteilungen.find((m) => m.zeichnung.organisationId === organisationId) : mitteilungen[0];
        if (!gewaehlt) throw new Fachfehler(404, "investor_not_found", "The investor is not part of this equalization.");
        return {
          bytes: erzeugeAusgleichMitteilung(gewaehlt.daten, sprache, { entwurf: true }),
          dateiName: `${NAME[sprache]}-${slug(fonds.kurzname)}-${ausgleich.valuta}-${slug(gewaehlt.zeichnung.investor)}-${sprache === "de" ? "vorschau" : "preview"}.pdf`,
        };
      });
      return c.body(Buffer.from(bytes), 200, { "Content-Type": "application/pdf", "Content-Disposition": dispositionKopf("inline", dateiName), "Cache-Control": "no-store" });
    })
    /** Gibt die Mitteilungen frei: je beteiligtem Investor eine PDF, unveränderlich gespeichert (SHA-256). Einmal je Ausgleich. */
    .post("/:id/equalizations/:equalizationId/notices/approve", pruefeFonds("param", ausgleichParam), pruefeFonds("json", freigabeEingabe), async (c) => {
      const { id, ausgleichId } = c.req.valid("param");
      const { sprache } = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        const fonds = await ladeFonds(tx, id);
        const [gesperrt] = await tx.select({ id: fondsAusgleich.id }).from(fondsAusgleich).where(and(eq(fondsAusgleich.id, ausgleichId), eq(fondsAusgleich.fondsId, id))).for("update");
        if (!gesperrt) throw new Fachfehler(404, "equalization_not_found", "Equalization not found.");
        // Urheber des Entwurfs dürfen die Mitteilungen nicht freigeben (wie bei Abruf und Ausschüttung).
        for (const person of (await urheberDerBuchung(tx, ausgleichId)) ?? []) verlangeAnderenAkteur(person, protokoll.akteur);
        const [vorhanden] = await tx.select({ id: fondsAusgleichMitteilung.id }).from(fondsAusgleichMitteilung).where(eq(fondsAusgleichMitteilung.ausgleichId, ausgleichId)).limit(1);
        if (vorhanden) throw new Fachfehler(409, "equalization_notices_exist", "The notices for this equalization are already approved.");
        const jetzt = new Date();
        const { ausgleich, mitteilungen } = await baueAusgleichsMitteilungen(tx, fonds, ausgleichId, jetzt);
        const ergebnisse = [];
        for (const { zeichnung: z, zahlung, daten } of mitteilungen) {
          const bytes = erzeugeAusgleichMitteilung(daten, sprache);
          const mitteilungId = randomUUID();
          const hash = sha256(bytes);
          const schluessel = `mitteilungen/${mitteilungId}/${hash}.pdf`;
          await speicher.schreibe(schluessel, bytes);
          const dateiName = `${NAME[sprache]}-${slug(fonds.kurzname)}-${ausgleich.valuta}-${slug(z.investor)}.pdf`;
          const [neu] = await tx.insert(fondsAusgleichMitteilung).values({
            id: mitteilungId, ausgleichId, fondsId: id, organisationId: z.organisationId, valuta: ausgleich.valuta, betrag: zahlung, sprache,
            dateiName, dateiSchluessel: schluessel, dateiSha256: hash, dateiGroesse: bytes.length, freigegebenVon: protokoll.akteur, freigegebenAm: jetzt,
          }).returning();
          await protokoll("anlegen", "fonds_ausgleich_mitteilung", mitteilungId, null, neu);
          ergebnisse.push({ id: mitteilungId, organisation: { id: z.organisationId, name: z.investor }, betrag: zahlung, dateiName, dateiSha256: hash });
        }
        await protokoll("mitteilungen_freigeben", "fonds_ausgleich", ausgleichId, null, { anzahl: ergebnisse.length, sprache });
        return ergebnisse;
      });
      return c.json(fondsAnApi({ ausgleichId, anzahl: ergebnis.length, mitteilungen: ergebnis }), 201);
    })
    /** Datei einer freigegebenen Mitteilung; Stichtag und Stand wie bei den Mitteilungen der Kapitalbewegungen. */
    .get("/:id/equalizations/notices/:noticeId/file", pruefeFonds("param", idParam.extend({ mitteilungId: z.uuid() })), pruefeFonds("query", schnittAbfrage), async (c) => {
      const { id, mitteilungId } = c.req.valid("param");
      const { stichtag, stand } = c.req.valid("query");
      const [m] = await lese(db, (tx) => tx.select().from(fondsAusgleichMitteilung).where(and(
        eq(fondsAusgleichMitteilung.id, mitteilungId), eq(fondsAusgleichMitteilung.fondsId, id), lte(fondsAusgleichMitteilung.valuta, stichtag),
        sql`${fondsAusgleichMitteilung.freigegebenAm} <= ${stand}::timestamptz`,
      )));
      if (!m) throw new Fachfehler(404, "notice_not_found", "Notice not found.");
      const bytes = await speicher.lese(m.dateiSchluessel);
      if (sha256(bytes) !== m.dateiSha256) throw new Fachfehler(500, "file_corrupt", "The stored file does not match its hash.");
      await protokolliereLesen(db, c, "fonds_ausgleich_mitteilung", mitteilungId, { dateiName: m.dateiName, sha256: m.dateiSha256 });
      return c.body(Buffer.from(bytes), 200, { "Content-Type": "application/pdf", "Content-Disposition": dispositionKopf("attachment", m.dateiName), "Cache-Control": "no-store", "X-File-Sha256": m.dateiSha256 });
    });
}
