import { Decimal, istZahlentyp, type KpiTyp, type KpiPeriodenart } from "@carraway/rechenkern";
import { z } from "zod";
import { Fachfehler } from "../fehler";

const dezimal = z.string().max(40).regex(/^-?\d+(\.\d+)?$/);
export const schwellenSchema = z.object({
  referencePeriod: z.enum(["month", "quarter", "year"]).optional(),
  direction: z.enum(["higher", "lower"]),
  warning: dezimal.nullable(),
  critical: dezimal.nullable(),
}).refine(({ direction, warning, critical }) => {
  if (warning === null || critical === null) return true;
  return direction === "higher" ? new Decimal(critical).lt(warning) : new Decimal(critical).gt(warning);
}, { message: "The critical threshold must be beyond the warning threshold." });

export function pruefeSchwellen(typ: KpiTyp, regel: z.infer<typeof schwellenSchema> | null | undefined) {
  if (regel && !istZahlentyp(typ)) throw new Fachfehler(400, "invalid_input", "Thresholds require a numeric metric.");
}

export function schwellenStatus(regel: z.infer<typeof schwellenSchema> | null, wert: string | null, art: KpiPeriodenart | null, katalogPeriode: KpiPeriodenart) {
  const bezug = regel?.referencePeriod ? { month: "monat", quarter: "quartal", year: "jahr" }[regel.referencePeriod] : katalogPeriode;
  if (!regel || wert === null || art !== bezug) return null;
  const zahl = new Decimal(wert);
  const erreicht = (grenze: string | null) => grenze !== null && (regel.direction === "higher" ? zahl.lte(grenze) : zahl.gte(grenze));
  return erreicht(regel.critical) ? "critical" as const : erreicht(regel.warning) ? "warning" as const : null;
}
