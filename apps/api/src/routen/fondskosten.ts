import { pruefeFonds } from "../fonds-pruefung";
import { fondsAnApi } from "../fonds-vertrag";
import { Hono } from "hono";
import { z } from "zod";
import { type Db } from "@carraway/db";
import { Decimal } from "@carraway/rechenkern";
import { erzeugeKontoauszug, erzeugeKontoauszugExcel } from "@carraway/berichte";
import { dispositionKopf } from "../dokumente/typ";
import { kontoauszugAus, kontoauszugDateiname, ladeKapitalkonten, XLSX } from "../kapital/kontoauszug";
import { ladeKostenbuchungen, rechneKosten } from "../kapital/fondskosten";
import { benoetigteKapitalfreigaben, legeKapitalentwurfAn } from "../instrumente/kapitalentwurf";
import { entwurfAnsicht } from "./kapitalentwuerfe";
import { betragEingabe, idParam, ladeFonds, optionalerText, schreibe, textEingabe } from "../schreiben";
import { lese } from "../zeitlimit";

/**
 * Verwaltungsvergütung und Fondskosten (Issue #157) und die Kapitalkonten der Investoren mit Rechenweg. Mount unter `/funds`.
 * Lesen = betrachter, Buchen und Stornieren = bearbeiter (Periodensperre gilt); beides entsteht als Entwurf und bucht erst mit der Freigabe (Issue #611). Die Pfade folgen noch den deutschen Namen des Bereichs
 * „Fonds, Kapital, Investoren“ (Ausnahme der Englisch-Prüfung bis zur Umstellung des Bereichs).
 */

const datum = z.iso.date();
const satz = z.string().regex(/^0?\.\d{1,6}$/, "Rate as a fraction with at most six decimal places, e.g. 0.02").refine((w) => Number(w) > 0, "Rate must be greater than zero");
const kostenEingabe = z.object({
  art: z.enum(["verwaltungsverguetung", "fondskosten"]),
  valuta: datum,
  betrag: betragEingabe.optional(),
  berechnung: z.object({ satz, von: datum, bis: datum }).optional(),
  verteilung: z.enum(["grundlage", "manuell"]).default("grundlage"),
  anteile: z.array(z.object({ organisationId: z.uuid(), betrag: z.string().regex(/^\d+(\.\d{1,2})?$/, "Non-negative amount with at most two decimal places") })).max(1000).optional(),
  bemerkung: optionalerText(1000),
});
const schnitt = z.object({ stichtag: datum.optional(), stand: z.iso.datetime({ offset: true }).optional() });
const stornoEingabe = z.object({ grund: textEingabe(500), valuta: datum.optional() });
const auszugAbfrage = schnitt.extend({ organisationId: z.uuid().optional(), sprache: z.enum(["de", "en"]).default("de"), format: z.enum(["pdf", "xlsx"]).default("pdf") });

export function fondsKostenRouten(db: Db) {
  return new Hono()
    .get("/:id/fees-and-expenses", pruefeFonds("param", idParam), pruefeFonds("query", schnitt), async (c) => {
      const { id } = c.req.valid("param");
      const { stichtag, stand } = c.req.valid("query");
      const daten = await lese(db, async (tx) => {
        const f = await ladeFonds(tx, id);
        const buchungen = await ladeKostenbuchungen(tx, id, stichtag, stand);
        const summe = (art: string) => buchungen.filter((b) => b.art === art).reduce((s, b) => s.plus(b.betrag), new Decimal(0)).toFixed(2);
        return { waehrung: f.waehrung, stichtag: stichtag ?? null, summen: { verwaltungsverguetung: summe("verwaltungsverguetung"), fondskosten: summe("fondskosten") }, buchungen };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    .post("/:id/fees-and-expenses/preview", pruefeFonds("param", idParam), pruefeFonds("json", kostenEingabe), async (c) => {
      const { id } = c.req.valid("param");
      const eingabe = c.req.valid("json");
      const daten = await lese(db, async (tx) => {
        const f = await ladeFonds(tx, id);
        return { ...(await rechneKosten(tx, f, eingabe)), waehrung: f.waehrung };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    .post("/:id/fees-and-expenses", pruefeFonds("param", idParam), pruefeFonds("json", kostenEingabe), async (c) => {
      const { id } = c.req.valid("param");
      const eingabe = c.req.valid("json");
      const buchung = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, id, { art: "fonds_kosten", eingabe });
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)) };
      });
      return c.json(fondsAnApi(buchung), 201);
    })
    .post("/:id/fees-and-expenses/:costEntryId/reverse", pruefeFonds("param", idParam.extend({ kostenId: z.uuid() })), pruefeFonds("json", stornoEingabe), async (c) => {
      const { id, kostenId } = c.req.valid("param");
      const { grund, valuta } = c.req.valid("json");
      const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
        await ladeFonds(tx, id);
        const { entwurf } = await legeKapitalentwurfAn(tx, protokoll, id, { art: "fonds_kosten_storno", bezugId: kostenId, eingabe: { grund, valuta } });
        return { entwurf: await entwurfAnsicht(tx, entwurf, await benoetigteKapitalfreigaben(tx, id)) };
      });
      return c.json(fondsAnApi(ergebnis), 201);
    })
    /**
     * Kapitalkonten aller Investoren zum Stichtag (wie im LP-Bericht, dieselbe Verteilung): Zusage, Abrufe, Einzahlungen, Ausschüttungen,
     * Verwaltungsvergütung, Fondskosten, NAV-Anteil, Netto-IRR und die Fortschreibung des Kontos als Rechenweg.
     */
    .get("/:id/capital-accounts", pruefeFonds("param", idParam), pruefeFonds("query", schnitt), async (c) => {
      const { id } = c.req.valid("param");
      const { stichtag: gewuenscht, stand } = c.req.valid("query");
      const daten = await lese(db, async (tx) => {
        const { fonds: f, stichtag, nav, konten } = await ladeKapitalkonten(tx, id, gewuenscht, stand);
        return {
          stichtag,
          waehrung: f.waehrung,
          nav,
          konten: konten.map((k) => ({
            organisationId: k.organisationId,
            investor: k.investor,
            zusage: k.zusage,
            anteil: k.anteil,
            ausgetreten: k.ausgetreten,
            abgerufen: k.abgerufen,
            eingezahlt: k.eingezahlt,
            offen: k.offen,
            ausgeschuettet: k.ausgeschuettet,
            offeneZusage: k.offeneZusage,
            wiederabrufbar: k.wiederabrufbar,
            ausschuettungsarten: k.ausschuettungsarten,
            verwaltungsverguetung: k.verwaltungsverguetung,
            fondskosten: k.fondskosten,
            kostenausgleich: k.kostenausgleich,
            ausgleichKapital: k.ausgleichKapital,
            ausgleichKosten: k.ausgleichKosten,
            ausgleichszins: k.ausgleichszins,
            ergebnisanteil: k.ergebnisanteil,
            navAnteil: k.navAnteil,
            nettoIrr: k.nettoIrr,
            schritte: k.fortschreibung,
          })),
        };
      });
      return c.json(fondsAnApi(daten), 200);
    })
    /**
     * Kapitalkontoauszug zum Stichtag (Issue #613): mit `organisationId` für einen Investor, sonst gesammelt für alle (eine Seite bzw.
     * eine Zeile je Investor). PDF oder Excel mit denselben Zahlen wie `GET /:id/capital-accounts`; nur freigegebene Buchungen.
     */
    .get("/:id/capital-accounts/statements", pruefeFonds("param", idParam), pruefeFonds("query", auszugAbfrage), async (c) => {
      const { id } = c.req.valid("param");
      const { stichtag, stand, organisationId, sprache, format } = c.req.valid("query");
      const auszug = await lese(db, async (tx) => kontoauszugAus(await ladeKapitalkonten(tx, id, stichtag, stand), new Date(), organisationId ? [organisationId] : undefined));
      const datei = kontoauszugDateiname(auszug, sprache, organisationId !== undefined);
      if (format === "xlsx") {
        const bytes = await erzeugeKontoauszugExcel(auszug, sprache);
        return c.body(Buffer.from(bytes), 200, { "Content-Type": XLSX, "Content-Disposition": dispositionKopf("attachment", `${datei}.xlsx`), "Cache-Control": "no-store" });
      }
      return c.body(Buffer.from(erzeugeKontoauszug(auszug, sprache)), 200, { "Content-Type": "application/pdf", "Content-Disposition": dispositionKopf("attachment", `${datei}.pdf`), "Cache-Control": "no-store" });
    });
}
