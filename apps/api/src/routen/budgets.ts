import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { beteiligung, budgetFassung, dokument, kennzahlDefinition, kennzahlWert, wertQuelle, type Db } from "@carraway/db";
import { budgetVorlage, DateiFehler, leseBudgetdatei, MAX_BUDGET_BYTES } from "@carraway/import";
import { istZahlentyp, kpiZeitraumPasst } from "@carraway/rechenkern";
import { aktuellerAkteur, hatRolle } from "../anmeldung/akteur";
import { sha256, type Speicher } from "../berichte/speicher";
import { legeDokumentAn, pruefeDokumentinhalt } from "../dokumente/speichern";
import { extrahiereSeiten } from "../dokumente/text";
import { dokumentSichtbar, verlangeZiele, type Ziel } from "../dokumente/ziele";
import { Fachfehler, fehlerAntwort } from "../fehler";
import { bestaetigeKennzahlWerte, speichereGepruefteKennzahlEntwuerfe } from "../kpi/wert";
import { ladeKennzahlAuswahl } from "../kpi/auswahl";
import { budgetPruefen } from "../kpi/budget";
import { pruefe } from "../pruefung";
import { ladeAktuellenKatalog } from "./kennzahlen";
import { idParam, schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";

const uploadGrenze = bodyLimit({
  maxSize: MAX_BUDGET_BYTES + 32 * 1024,
  onError: (c) => fehlerAntwort(c, 413, "document_too_large", "Budget files must be at most 2 MB."),
});
const dateiSchema = z.object({ file: z.file().max(MAX_BUDGET_BYTES) });
const entwurfSchema = dateiSchema.extend({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  title: z.string().trim().min(1).max(120),
});
const budgetParam = idParam.extend({ budgetId: z.uuid() });
const vorlagenSchema = z.object({
  year: z.coerce.number().int().min(1900).max(2200),
  granularity: z.enum(["month", "quarter", "year"]),
  language: z.enum(["de", "en"]).default("de"),
});
const reviewSchema = z.object({ decision: z.enum(["confirmed", "discarded"]) });

async function leseDatei(datei: File) {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  try {
    return { bytes, datei: await leseBudgetdatei(bytes), hash: sha256(bytes) };
  } catch (e) {
    if (e instanceof DateiFehler) throw new Fachfehler(422, "import_file_unreadable", "The budget file could not be read.", { reason: e.code });
    throw e;
  }
}

async function budgetZiel(tx: Tx, c: Context, id: string, sperren = false): Promise<Ziel[]> {
  const abfrage = tx.select({ fondsId: beteiligung.fondsId }).from(beteiligung).where(eq(beteiligung.id, id));
  const [b] = await (sperren ? abfrage.for("update") : abfrage);
  if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
  const akteur = aktuellerAkteur(c);
  if (!hatRolle(akteur, b.fondsId, "bearbeiter", "dokumente")) {
    throw new Fachfehler(403, "forbidden", "Permission to attach documents to this investment is required.");
  }
  const ziele: Ziel[] = [{ typ: "beteiligung", id }];
  await verlangeZiele(tx, akteur, ziele, "bearbeiter");
  return ziele;
}

const fassungsAntwort = (f: typeof budgetFassung.$inferSelect) => ({
  id: f.id, title: f.titel, version: f.nummer, status: f.status, createdAt: f.erstelltAm, reviewedAt: f.geprueftAm,
});

export function budgetRouten(db: Db, speicher: Speicher) {
  return new Hono()
    .get("/:id/metrics/budgets", pruefe("param", idParam), async (c) => {
      const { id } = c.req.valid("param");
      const akteur = aktuellerAkteur(c);
      const data = await lese(db, (tx) => tx.select({
        fassung: budgetFassung,
        documentId: dokument.id, fileName: dokument.dateiname,
        count: sql<number>`(SELECT count(*)::int FROM kennzahl_wert WHERE budget_fassung_id = ${budgetFassung.id})`,
      }).from(budgetFassung).leftJoin(dokument, and(eq(dokument.id, budgetFassung.dokumentId),
        inArray(dokument.status, ["aktiv", "ersetzt"]), dokumentSichtbar(akteur, sql`${dokument.id}`)))
        .where(eq(budgetFassung.beteiligungId, id)).orderBy(desc(budgetFassung.nummer)));
      return c.json({ data: data.map(({ fassung, ...z }) => ({ ...fassungsAntwort(fassung), ...z })) }, 200);
    })
    .get("/:id/metrics/budgets/template", pruefe("param", idParam), pruefe("query", vorlagenSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { year, granularity, language } = c.req.valid("query");
      const art = { month: "monat", quarter: "quartal", year: "jahr" } as const;
      const perioden = Array.from({ length: granularity === "month" ? 12 : granularity === "quarter" ? 4 : 1 }, (_, i) =>
        granularity === "month" ? `${year}-${String(i + 1).padStart(2, "0")}` : granularity === "quarter" ? `${year}-Q${i + 1}` : String(year));
      const katalog = await lese(db, async (tx) => {
        const [b] = await tx.select({ fondsId: beteiligung.fondsId }).from(beteiligung).where(eq(beteiligung.id, id));
        if (!b) throw new Fachfehler(404, "investment_not_found", "Investment not found.");
        const satz = new Set((await ladeKennzahlAuswahl(tx, b.fondsId, id)).fuer(id));
        const passend = (await ladeAktuellenKatalog(tx, `${year}-12-31`, true))
          .filter((d) => istZahlentyp(d.typ) && kpiZeitraumPasst(art[granularity], d.periodizitaet));
        const gewaehlt = passend.filter((d) => satz.has(d.schluessel));
        return (gewaehlt.length ? gewaehlt : passend).map((d) => ({ key: d.schluessel, name: language === "de" ? d.bezeichnungDe : d.bezeichnungEn }));
      });
      return c.body(await budgetVorlage(perioden, katalog, language), 200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="budget-${year}.xlsx"`,
      });
    })
    .get("/:id/metrics/budgets/:budgetId", pruefe("param", budgetParam), async (c) => {
      const { id, budgetId } = c.req.valid("param");
      const data = await lese(db, async (tx) => {
        const [fassung] = await tx.select().from(budgetFassung)
          .where(and(eq(budgetFassung.id, budgetId), eq(budgetFassung.beteiligungId, id)));
        if (!fassung) throw new Fachfehler(404, "not_found", "Budget version not found.");
        const values = await tx.select({
          id: kennzahlWert.id, key: kennzahlDefinition.schluessel, nameDe: kennzahlDefinition.bezeichnungDe, nameEn: kennzahlDefinition.bezeichnungEn,
          unit: kennzahlDefinition.einheit, periodStart: kennzahlWert.periodeBeginn, periodEnd: kennzahlWert.periodeEnde, value: kennzahlWert.wert,
        }).from(kennzahlWert).innerJoin(kennzahlDefinition, eq(kennzahlWert.definitionId, kennzahlDefinition.id))
          .where(eq(kennzahlWert.budgetFassungId, budgetId)).orderBy(kennzahlDefinition.reihenfolge, kennzahlDefinition.schluessel, kennzahlWert.periodeBeginn);
        return { ...fassungsAntwort(fassung), values };
      });
      return c.json(data, 200);
    })
    .post("/:id/metrics/budgets/preview", pruefe("param", idParam), uploadGrenze, pruefe("form", dateiSchema), async (c) => {
      const { id } = c.req.valid("param");
      await lese(db, (tx) => budgetZiel(tx, c, id));
      const datei = await leseDatei(c.req.valid("form").file);
      const vorschau = await lese(db, (tx) => budgetPruefen(tx, id, datei.datei, datei.hash));
      return c.json(vorschau, 200);
    })
    .post("/:id/metrics/budgets", pruefe("param", idParam), uploadGrenze, pruefe("form", entwurfSchema), async (c) => {
      const { id } = c.req.valid("param");
      const { file, digest, title } = c.req.valid("form");
      await lese(db, (tx) => budgetZiel(tx, c, id));
      const datei = await leseDatei(file);
      const akteur = aktuellerAkteur(c);
      const vorbereitet = await pruefeDokumentinhalt(speicher, datei.bytes, file.name, extrahiereSeiten,
        datei.datei.typ === "csv" ? () => ({ art: "csv", mime: "text/csv" }) : undefined);
      const fassung = await schreibe(db, c, async (tx, protokoll) => {
        const ziele = await budgetZiel(tx, c, id, true);
        const [offen] = await tx.select({ fassung: budgetFassung, hash: dokument.sha256 })
          .from(budgetFassung).innerJoin(dokument, eq(dokument.id, budgetFassung.dokumentId))
          .where(and(eq(budgetFassung.beteiligungId, id), eq(budgetFassung.status, "draft")));
        if (offen?.hash === datei.hash && offen.fassung.titel === title) return offen.fassung;
        if (offen) throw new Fachfehler(409, "budget_draft_exists", "Review the existing draft budget before creating another one.");
        const vorschau = await budgetPruefen(tx, id, datei.datei, datei.hash);
        if (vorschau.digest !== digest) throw new Fachfehler(409, "budget_preview_changed", "Check the budget preview again before importing it.");
        const [letzte] = await tx.select({ nummer: budgetFassung.nummer }).from(budgetFassung)
          .where(eq(budgetFassung.beteiligungId, id)).orderBy(desc(budgetFassung.nummer)).limit(1);
        const d = await legeDokumentAn(tx, protokoll, { id: akteur.id, name: akteur.name }, vorbereitet, { klassifikation: "beleg", vertraulich: true, ziele });
        const [neu] = await tx.insert(budgetFassung).values({
          beteiligungId: id, dokumentId: d.id, titel: title, nummer: (letzte?.nummer ?? 0) + 1, erstelltVon: akteur.id,
        }).returning();
        const neuanlagen = vorschau.values.map((z) => ({
          id: crypto.randomUUID(), beteiligungId: id, budgetFassungId: neu!.id, definitionId: z.definitionId,
          periodeBeginn: z.periodStart, periodeEnde: z.periodEnd, szenario: "plan" as const, wert: z.value, quelle: "import" as const, erfasstVon: akteur.id,
        }));
        await speichereGepruefteKennzahlEntwuerfe(tx, protokoll, neuanlagen);
        await tx.insert(wertQuelle).values(vorschau.values.map((z, i) => ({
          objektTyp: "kennzahl_wert", objektId: neuanlagen[i]!.id, feld: z.key, wert: z.value, dokumentId: d.id,
          seite: 1, zitat: `R${z.row}C${z.column} · ${z.period}`, erstelltVon: akteur.id,
        })));
        await protokoll("anlegen", "budget_fassung", neu!.id, null, neu);
        return neu!;
      });
      return c.json(fassungsAntwort(fassung), 201);
    })
    .post("/:id/metrics/budgets/:budgetId/review", pruefe("param", budgetParam), pruefe("json", reviewSchema), async (c) => {
      const { id, budgetId } = c.req.valid("param");
      const { decision } = c.req.valid("json");
      const fassung = await schreibe(db, c, async (tx, protokoll) => {
        const [alt] = await tx.select().from(budgetFassung)
          .where(and(eq(budgetFassung.id, budgetId), eq(budgetFassung.beteiligungId, id))).for("update");
        if (!alt) throw new Fachfehler(404, "not_found", "Budget version not found.");
        if (alt.status === decision) return alt;
        if (alt.status !== "draft") throw new Fachfehler(409, "budget_already_reviewed", "The budget has already been reviewed.");
        const jetzt = new Date();
        const aktion = decision === "confirmed" ? "bestaetigen" : "verwerfen";
        const vorher = await tx.select().from(kennzahlWert).where(eq(kennzahlWert.budgetFassungId, budgetId)).for("update");
        if (decision === "confirmed") {
          await bestaetigeKennzahlWerte(tx, protokoll, vorher, jetzt);
        } else {
          const nachher = await tx.update(kennzahlWert).set({ verworfenAm: jetzt, verworfenVon: protokoll.akteur })
            .where(eq(kennzahlWert.budgetFassungId, budgetId)).returning();
          const vorherNachId = new Map(vorher.map((w) => [w.id, w]));
          await protokoll.mehrere(nachher.map((w) => ({ aktion, tabelle: "kennzahl_wert", datensatzId: w.id, vorher: vorherNachId.get(w.id), nachher: w })));
        }
        const [neu] = await tx.update(budgetFassung).set({ status: decision, geprueftVon: protokoll.akteur, geprueftAm: jetzt })
          .where(eq(budgetFassung.id, budgetId)).returning();
        await protokoll(aktion, "budget_fassung", budgetId, alt, neu);
        return neu!;
      });
      return c.json(fassungsAntwort(fassung), 200);
    });
}
