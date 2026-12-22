import { formatDatum } from "@carraway/ui";
import type { HeuteAbschnitt, HeuteZeile } from "../api/heute";
import type { Texte } from "../i18n";
import { periodeKurz } from "./kennzahlen";
import { formatBetragCent } from "./zahl";
import { zeitraumText } from "./zeitraumtext";

export type Quelle = HeuteAbschnitt["source"];

/** Ein offener Vorgang der Liste, fertig beschriftet. */
export interface Vorgang {
  schluessel: string;
  quelle: Quelle;
  zeile: HeuteZeile;
  titel: string;
  /** Kernangabe in Worten. */
  angabe: string;
  /** Kernangabe ohne den Fondsnamen, den die Zusammenfassung eigens nennt. */
  bezug: string;
  /** Datum als Text, ohne Hinweis auf Überfälligkeit. */
  datum: string | null;
}

export const FREIGABEARTEN: ReadonlySet<Quelle> = new Set<Quelle>(["valuations", "capitalDrafts", "interestRuns", "reports", "filings", "vouchers", "metrics"]);
export const AUFGABENARTEN: ReadonlySet<Quelle> = new Set<Quelle>(["followUps", "tasks"]);

/** Quellen, deren `detail` ein Wert zum Übersetzen oder ohne Anzeige ist. */
const OHNE_DETAIL: ReadonlySet<Quelle> = new Set<Quelle>(["morningList", "capitalDrafts", "deadlines", "interestRuns", "filings", "metrics", "valuations"]);

function beschrifte(quelle: Quelle, z: HeuteZeile, t: Texte["arbeit"]["heute"], sprache: "de" | "en"): Vorgang {
  // Meldungen tragen ihren Namen in beiden Sprachen und die Periode.
  const name = sprache === "en" && z.titleEn ? z.titleEn : z.title;
  const titel = quelle === "dealInbox" ? t.eingang(z.count ?? 0)
    : quelle === "filings" && z.detail ? `${name} ${zeitraumText(z.detail, sprache)}`
    : name || z.fundName || "";
  const betrag = (wert: string) => formatBetragCent(wert, sprache, z.currency);
  const teile = [
    z.value ? betrag(z.value) : null,
    z.previousValue ? t.bisher(betrag(z.previousValue)) : null,
    quelle === "deadlines" && z.detail ? t.fristSchritt(z.detail) : null,
    quelle === "deadlines" ? t.fristTage(z.count ?? 0) : null,
    quelle === "interestRuns" && z.detail ? t.zinsschritt(z.detail) : null,
    quelle === "metrics" && z.detail ? periodeKurz(...(z.detail.split("/") as [string, string])) : null,
    quelle === "metrics" ? t.eingereicht(z.count ?? 0) : null,
    OHNE_DETAIL.has(quelle) ? null : z.detail,
  ].filter((x): x is string => Boolean(x));
  const mitFonds = z.fundName && z.fundName !== titel ? [...teile, z.fundName] : teile;
  const datum = !z.date ? null : z.date.length > 10
    ? new Date(z.date).toLocaleString(sprache === "en" ? "en-GB" : "de-DE", { dateStyle: "medium", timeStyle: "short" })
    : formatDatum(z.date, sprache);
  return { schluessel: `${quelle}:${z.id}`, quelle, zeile: z, titel, angabe: mitFonds.join(" · "), bezug: teile.join(" · "), datum };
}

/** Alle gezählten Vorgänge in einer Liste: überfällige zuerst, dann nach Datum; ohne Datum am Ende. */
export function vorgaenge(abschnitte: readonly HeuteAbschnitt[], t: Texte["arbeit"]["heute"], sprache: "de" | "en"): Vorgang[] {
  return abschnitte.filter((a) => a.counted)
    .flatMap((a) => a.rows.map((z) => beschrifte(a.source, z, t, sprache)))
    .sort((a, b) => Number(b.zeile.overdue) - Number(a.zeile.overdue) || (a.zeile.date ?? "9999").localeCompare(b.zeile.date ?? "9999"));
}
