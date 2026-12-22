import { formatDatum } from "@carraway/ui";

/** Bezeichnung des Zeitraums eines Laufs: Kennung wie `2026-Q3` als „Q3 2026“ lesbar, sonst das Datum. */
export function zeitraumText(kennung: string, sprache: "de" | "en"): string {
  const q = /^(\d{4})-([QH])(\d)$/.exec(kennung);
  if (q) return `${q[2]}${q[3]} ${q[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(kennung) ? formatDatum(kennung, sprache) : kennung;
}
