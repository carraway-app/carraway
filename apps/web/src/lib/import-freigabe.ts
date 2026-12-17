import type { Ich } from "../api/anmeldung";
import { laufFonds, vorschauZaehler, type Importlauf } from "../api/import";
import type { Texte } from "../i18n";
import { hatBereich, hatIrgendwoRolle, hatRolle } from "./rechte";

/** Warum die Person nicht übernehmen kann (Text), oder `null`. Die API entscheidet endgültig; hier wird nur nichts angeboten, was sie ablehnt. */
export function uebernahmeSperrgrund(t: Texte, lauf: Importlauf, ich: Ich): string | null {
  const d = t.datenuebernahme.uebernehmen;
  if (ich.technisch) return d.nurMensch;
  if (lauf.hochgeladenVon === ich.id) return `${d.selbstHochgeladen} ${d.anAndere}`;
  if (lauf.geprueftVon === ich.id) return `${d.selbstGeprueft} ${d.erneutDurchUpload}`;
  const fonds = laufFonds(lauf);
  const neueFonds = (fonds?.neu.length ?? 0) > 0;
  const hatRolleAnFonds = fonds && fonds.ids.length > 0 ? fonds.ids.every((id) => hatRolle(ich, id, "freigeber")) : hatIrgendwoRolle(ich, "freigeber");
  if (lauf.eingeschraenkt || !hatRolleAnFonds || (neueFonds && !ich.globalVerwalter)) return d.keineRolle;
  if (lauf.status !== "geprueft") return d.nichtGeprueft;
  const zaehler = vorschauZaehler(lauf);
  const bereiche = ["kontakte", "portfolio", "finanzen"];
  if (neueFonds) bereiche.push("fondsverwaltung");
  if ((zaehler.kennzahlen?.zeilen ?? 0) > 0) bereiche.push("kennzahlen");
  if ((zaehler.mitarbeiterzuteilungen?.zeilen ?? 0) > 0) bereiche.push("einzelzuteilungen");
  if (!bereiche.every((bereich) => hatBereich(ich, bereich))) return d.fehlendeBereiche;
  return null;
}
