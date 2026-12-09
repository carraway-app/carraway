import { and, eq, inArray, isNull } from "drizzle-orm";
import { kennzahlDefinition, kennzahlWert } from "@carraway/db";
import { istZahlentyp, kpiZeitraumAus, kpiZeitraumPasst } from "@carraway/rechenkern";
import { parseZahl, type leseBudgetdatei } from "@carraway/import";
import { sha256 } from "../berichte/speicher";
import { Fachfehler } from "../fehler";
import type { Tx } from "../zeitlimit";
import { kanonischerWert, katalogVersionAm, ladeKatalogVersionen } from "./wert";

type Datei = Awaited<ReturnType<typeof leseBudgetdatei>>;
type Befundcode = "header" | "period" | "duplicate_period" | "duplicate_metric" | "metric" | "frequency" | "value"
  | "ambiguous_number" | "date_header" | "empty" | "too_many_values" | "pending" | "replaces" | "additional_sheets" | "cached_formulas" | "overlap";
type Befund = { severity: "error" | "warning"; code: Befundcode; row: number | null; column: number | null };
type Zuordnung = {
  row: number; column: number; key: string; nameDe: string; nameEn: string; unit: string; period: string;
  periodStart: string; periodEnd: string; value: string; definitionId: string; previousId: string | null;
};

const bezeichnungsSpalten = new Set(["bezeichnung", "name"]);
const schluesselSpalten = new Set(["kennzahlschlüssel", "kennzahl", "metric key", "metric", "key", "schluessel"]);
const MAX_WERTE = 1200;

export async function budgetPruefen(tx: Tx, id: string, datei: Datei, hash: string) {
  const issues: Befund[] = [];
  const values: Zuordnung[] = [];
  const melde = (code: Befundcode, row: number | null, column: number | null, severity: Befund["severity"] = "error") =>
    issues.push({ code, row, column, severity });
  const [roherKopf = [], ...rohzeilen] = datei.zeilen;
  const kopf = roherKopf.map((k) => k.trim());
  const namensspalte = bezeichnungsSpalten.has(kopf[1]?.toLowerCase() ?? "");
  const beginn = namensspalte ? 2 : 1;
  const letzteSpalte = Math.max(0, ...datei.zeilen.map((z) => z.findLastIndex((w) => !!w.trim())));
  if (!schluesselSpalten.has(kopf[0]?.toLowerCase() ?? "") || letzteSpalte < beginn) melde("header", 1, 1);
  if (datei.weitereBlaetter) melde("additional_sheets", null, null, "warning");
  if (datei.formeln) melde("cached_formulas", null, null, "warning");

  const perioden = new Set<string>();
  const spalten = Array.from({ length: Math.max(0, letzteSpalte + 1 - beginn) }, (_, i) => {
    const index = i + beginn;
    const label = kopf[index]?.toUpperCase() ?? "";
    const z = kpiZeitraumAus(label);
    if (!z || Number(label.slice(0, 4)) < 1900 || Number(label.slice(0, 4)) > 2200) {
      melde(/^\d{4}-\d{2}-\d{2}$/.test(label) ? "date_header" : "period", 1, index + 1);
      return null;
    }
    if (perioden.has(label)) {
      melde("duplicate_period", 1, index + 1);
      return null;
    }
    perioden.add(label);
    return { ...z, index, label };
  }).filter((z) => z !== null);

  const zeilen = rohzeilen.map((z, i) => ({ index: i + 2, key: z[0]?.trim() ?? "", zellen: z }))
    .filter((z) => z.zellen.slice(beginn).some((w) => w.trim()));
  const anzahl = zeilen.reduce((summe, z) => summe + z.zellen.slice(beginn).filter((w) => w.trim()).length, 0);
  if (!anzahl) melde("empty", null, null);
  if (anzahl > MAX_WERTE) {
    melde("too_many_values", null, null);
    return { issues, values, digest: null };
  }

  const schluessel = [...new Set(zeilen.map((z) => z.key).filter(Boolean))];
  const versionen = await ladeKatalogVersionen(tx, schluessel);
  const vorhandene = schluessel.length ? await tx.select({
    key: kennzahlDefinition.schluessel, beginn: kennzahlWert.periodeBeginn, ende: kennzahlWert.periodeEnde,
    id: kennzahlWert.id, status: kennzahlWert.status, bestaetigtAm: kennzahlWert.bestaetigtAm, folge: kennzahlWert.folge,
  }).from(kennzahlWert).innerJoin(kennzahlDefinition, eq(kennzahlWert.definitionId, kennzahlDefinition.id))
    .where(and(eq(kennzahlWert.beteiligungId, id), eq(kennzahlWert.szenario, "plan"), isNull(kennzahlWert.verworfenAm),
      inArray(kennzahlDefinition.schluessel, schluessel), inArray(kennzahlWert.periodeBeginn, spalten.map((z) => z.beginn)))) : [];
  const belegung = new Map<string, typeof vorhandene>();
  for (const v of vorhandene) {
    const key = `${v.key}|${v.beginn}|${v.ende}`;
    const werte = belegung.get(key) ?? [];
    werte.push(v);
    belegung.set(key, werte);
  }
  const gesehen = new Set<string>();
  for (const zeile of zeilen) {
    if (gesehen.has(zeile.key)) {
      melde("duplicate_metric", zeile.index, 1);
      continue;
    }
    gesehen.add(zeile.key);
    const katalog = versionen.get(zeile.key);
    if (!katalog) {
      melde("metric", zeile.index, 1);
      continue;
    }
    const belegt = spalten.filter((z) => zeile.zellen[z.index]?.trim());
    if (belegt.some((z, i) => belegt.slice(i + 1).some((a) => z.beginn <= a.ende && a.beginn <= z.ende))) {
      melde("overlap", zeile.index, 1, "warning");
    }
    for (const z of belegt) {
      const d = katalogVersionAm(katalog, z.ende);
      if (!d || !istZahlentyp(d.typ)) { melde("metric", zeile.index, z.index + 1); continue; }
      if (!kpiZeitraumPasst(z.art, d.periodizitaet)) { melde("frequency", zeile.index, z.index + 1); continue; }
      const roh = zeile.zellen[z.index]!.trim();
      const nativeZahl = datei.zahlzellen.has(`${zeile.index}:${z.index + 1}`);
      if (!nativeZahl && /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(roh)) {
        melde("ambiguous_number", zeile.index, z.index + 1);
        continue;
      }
      const einfach = /^-?\d+(?:[.,]\d+)?$/;
      const deutsch = /^-?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/;
      const englisch = /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
      const dezimal = einfach.test(roh) || deutsch.test(roh) || englisch.test(roh) ? parseZahl(roh, "dezimal") : null;
      let value: string;
      try {
        value = kanonischerWert(d.typ, dezimal ?? "");
      } catch (e) {
        if (!(e instanceof Fachfehler)) throw e;
        melde("value", zeile.index, z.index + 1);
        continue;
      }
      const bisher = belegung.get(`${d.schluessel}|${z.beginn}|${z.ende}`) ?? [];
      if (bisher.some((v) => v.status !== "bestaetigt")) melde("pending", zeile.index, z.index + 1);
      const aktuell = bisher.filter((v) => v.bestaetigtAm !== null)
        .sort((a, b) => b.bestaetigtAm!.getTime() - a.bestaetigtAm!.getTime() || b.folge - a.folge)[0];
      if (aktuell) melde("replaces", zeile.index, z.index + 1, "warning");
      values.push({
        row: zeile.index, column: z.index + 1, key: d.schluessel, nameDe: d.bezeichnungDe, nameEn: d.bezeichnungEn, unit: d.einheit,
        period: z.label, periodStart: z.beginn, periodEnd: z.ende, value, definitionId: d.id, previousId: aktuell?.id ?? null,
      });
    }
  }
  const digest = values.length && !issues.some((f) => f.severity === "error")
    ? sha256(Buffer.from(JSON.stringify({ hash, values, issues }))) : null;
  return { issues, values, digest };
}
