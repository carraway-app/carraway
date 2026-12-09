import { and, asc, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { beteiligung, dokument, dokumentSeite, dokumentVerknuepfung, kennzahlAbfrage, kennzahlAbfrageDatei, wertQuelle, type Db } from "@carraway/db";
import { lesePortfolioBericht } from "@carraway/import";
import { aktuellerAkteur } from "../anmeldung/akteur";
import { dokumentSichtbar } from "../dokumente/ziele";
import { Fachfehler } from "../fehler";
import { geltendeDefinition, legeKennzahlEntwurfAn, pruefeZeitraum } from "../kpi/wert";
import { pruefe } from "../pruefung";
import { darfFondsSehen } from "../rechte/sichtbarkeit";
import { idParam, schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";

const schluessel = z.enum(["revenue", "operating_result", "preliminary_result", "cash_position"]);
const intern = { revenue: "umsatz", operating_result: "betriebsergebnis", preliminary_result: "vorlaeufiges_ergebnis", cash_position: "liquiditaet" } as const;
const anfrage = z.object({
  documentId: z.uuid(),
  type: z.enum(["bwa", "trialBalance"]),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  bankAccounts: z.array(z.string().regex(/^\d{1,9}$/)).max(15).default([]),
  selected: z.array(z.object({ key: schluessel, value: z.string().regex(/^-?\d{1,16}\.\d{2}$/) })).min(1).max(3).optional(),
}).refine((e) => new Set(e.bankAccounts).size === e.bankAccounts.length &&
  (!e.selected || new Set(e.selected.map((s) => s.key)).size === e.selected.length));

type Eingabe = z.infer<typeof anfrage>;

async function vorschau(tx: Tx, c: Context, beteiligungId: string, e: Eingabe) {
  const leer = (status: "pending_text" | "period_mismatch" | "manual_review") => ({
    status, proposals: [] as ReturnType<typeof lesePortfolioBericht>["proposals"],
    missing: e.type === "bwa" ? ["revenue", "operating_result", "preliminary_result"] : ["cash_position"],
  });
  const [b] = await tx.select({ fondsId: beteiligung.fondsId }).from(beteiligung).where(eq(beteiligung.id, beteiligungId));
  if (!b || !darfFondsSehen(c, b.fondsId, "dokumente") || !darfFondsSehen(c, b.fondsId, "portfolio")) {
    throw new Fachfehler(404, "document_not_found", "Document not found.");
  }
  const akteur = aktuellerAkteur(c);
  const [d] = await tx.select({ status: dokument.textStatus, mime: dokument.mime }).from(dokument)
    .innerJoin(dokumentVerknuepfung, eq(dokumentVerknuepfung.dokumentId, dokument.id))
    .where(and(eq(dokument.id, e.documentId), eq(dokument.status, "aktiv"), eq(dokumentVerknuepfung.zielTyp, "beteiligung"),
      eq(dokumentVerknuepfung.zielId, beteiligungId), dokumentSichtbar(akteur, sql`${dokument.id}`)));
  if (!d) throw new Fachfehler(404, "document_not_found", "Document not found.");
  if (d.mime !== (e.type === "bwa" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) {
    return leer("manual_review");
  }
  const externePeriode = await tx.select({ start: kennzahlAbfrage.periodeBeginn, end: kennzahlAbfrage.periodeEnde })
    .from(kennzahlAbfrageDatei).innerJoin(kennzahlAbfrage, eq(kennzahlAbfrage.id, kennzahlAbfrageDatei.abfrageId))
    .where(and(eq(kennzahlAbfrageDatei.dokumentId, e.documentId), eq(kennzahlAbfrage.beteiligungId, beteiligungId)));
  if (externePeriode.some((p) => p.start !== e.periodStart || p.end !== e.periodEnd)) return leer("period_mismatch");
  if (d.status === "ausstehend") return leer("pending_text");
  if (d.status !== "vorhanden") return leer("manual_review");
  const seiten = await tx.select({ seite: dokumentSeite.seite, text: dokumentSeite.text }).from(dokumentSeite)
    .where(and(eq(dokumentSeite.dokumentId, e.documentId), eq(dokumentSeite.quelle, "text"))).orderBy(asc(dokumentSeite.seite)).limit(51);
  if (!seiten.length || seiten.length > 50) return leer("manual_review");
  const auszug = lesePortfolioBericht(seiten, e.type, { start: e.periodStart, end: e.periodEnd }, e.bankAccounts);
  const verwendbar: typeof auszug.proposals = [];
  for (const v of auszug.proposals) {
    try {
      const d = await geltendeDefinition(tx, intern[v.key], e.periodEnd);
      pruefeZeitraum(e.periodStart, e.periodEnd, d);
      if (d.typ === "betrag" && d.einheit === "EUR") verwendbar.push(v);
    } catch (e) {
      if (!(e instanceof Fachfehler)) throw e;
    }
  }
  return {
    status: auszug.status === "review" && !verwendbar.length ? "manual_review" as const : auszug.status,
    proposals: verwendbar,
    missing: [...auszug.missing, ...auszug.proposals.filter((v) => !verwendbar.includes(v)).map((v) => v.key)],
  };
}

export function kennzahlDokumentRouten(db: Db) {
  return new Hono().post("/:id/metrics/document-suggestions", pruefe("param", idParam), pruefe("json", anfrage), async (c) => {
    const { id } = c.req.valid("param");
    const e = c.req.valid("json");
    pruefeZeitraum(e.periodStart, e.periodEnd);
    if (!e.selected) {
      const auszug = await lese(db, (tx) => vorschau(tx, c, id, e));
      return c.json({ ...auszug, createdIds: [] as string[] });
    }
    const ergebnis = await schreibe(db, c, async (tx, protokoll) => {
      const [d] = await tx.select({ id: dokument.id }).from(dokument).where(eq(dokument.id, e.documentId)).for("share");
      if (!d) throw new Fachfehler(404, "document_not_found", "Document not found.");
      // Die Bestätigung gilt nur für die Vorschläge, die der Benutzer gesehen und ausgewählt hat.
      const aktuell = await vorschau(tx, c, id, e);
      const ids: string[] = [];
      for (const { key, value } of e.selected!) {
        const v = aktuell.proposals.find((v) => v.key === key && v.value === value);
        if (!v) throw new Fachfehler(409, "metric_document_suggestion_changed", "Reload the document suggestions before accepting them.");
        const { zeile } = await legeKennzahlEntwurfAn(tx, protokoll, id, {
          schluessel: intern[v.key], periodeBeginn: e.periodStart, periodeEnde: e.periodEnd, szenario: "ist", wert: v.value,
        }, "import");
        await tx.insert(wertQuelle).values(v.evidence.map((f) => ({
          objektTyp: "kennzahl_wert", objektId: zeile.id, feld: intern[v.key], wert: zeile.wert,
          dokumentId: e.documentId, seite: f.page, zitat: f.quote, erstelltVon: protokoll.akteur,
        })));
        ids.push(zeile.id);
      }
      return { ...aktuell, createdIds: ids };
    });
    return c.json(ergebnis);
  });
}
