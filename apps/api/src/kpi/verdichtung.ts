import { istZahlentyp, kpiPeriodenart, kpiVerdichte, kpiZeitraumAus, type KpiAggregation, type KpiPeriodenart, type KpiTyp, type KpiZeile } from "@carraway/rechenkern";

const szenarien = ["ist", "plan", "forecast"] as const;
type Zeitraum = NonNullable<ReturnType<typeof kpiZeitraumAus>>;
type Wert = Pick<KpiZeile, "periodeBeginn" | "periodeEnde" | "wert" | "szenario">;

function zielzeitraum(beginn: string, art: KpiPeriodenart): Zeitraum {
  const jahr = beginn.slice(0, 4);
  const quartal = Math.ceil(Number(beginn.slice(5, 7)) / 3);
  return kpiZeitraumAus(art === "monat" ? beginn.slice(0, 7) : art === "quartal" ? `${jahr}-Q${quartal}` : jahr)!;
}

/** Direkte Werte haben Vorrang. Ein Endstand braucht einen Wert zum Periodenende, Summen und Durchschnitte brauchen vollständige Zeiträume. */
export function verdichteZeitreihe<T extends Wert>(
  werte: T[], art: KpiPeriodenart, typ: KpiTyp, aggregation: KpiAggregation, von: string, bis: string,
) {
  const gruppen = new Map<string, { zeitraum: Zeitraum; werte: T[] }>();
  for (const w of werte) {
    if (!kpiPeriodenart(w.periodeBeginn, w.periodeEnde)) continue;
    const zeitraum = zielzeitraum(w.periodeBeginn, art);
    if (zeitraum.beginn < von || zeitraum.ende > bis || w.periodeEnde > zeitraum.ende) continue;
    const gruppe = gruppen.get(zeitraum.beginn) ?? { zeitraum, werte: [] };
    gruppe.werte.push(w);
    gruppen.set(zeitraum.beginn, gruppe);
  }
  return [...gruppen.values()].sort((a, b) => a.zeitraum.beginn.localeCompare(b.zeitraum.beginn)).map(({ zeitraum, werte }) => {
    const szenarioWert = (szenario: Wert["szenario"]) => {
      const meine = werte.filter((w) => w.szenario === szenario);
      const direkt = meine.find((w) => w.periodeBeginn === zeitraum.beginn && w.periodeEnde === zeitraum.ende);
      if (direkt) return { wert: direkt.wert, direkt, anzahl: 1 };
      if (!istZahlentyp(typ)) return null;
      const monate = meine.filter((w) => kpiPeriodenart(w.periodeBeginn, w.periodeEnde) === "monat");
      const quartale = meine.filter((w) => kpiPeriodenart(w.periodeBeginn, w.periodeEnde) === "quartal");
      if (aggregation === "stand") {
        const ende = monate.find((w) => w.periodeEnde === zeitraum.ende) ?? quartale.find((w) => w.periodeEnde === zeitraum.ende);
        return ende ? { wert: ende.wert, direkt: null, anzahl: 1 } : null;
      }
      const vollstaendig = art === "quartal" && monate.length === 3 ? monate
        : art === "jahr" && monate.length === 12 ? monate
        : art === "jahr" && quartale.length === 4 ? quartale : [];
      const wert = kpiVerdichte(aggregation, vollstaendig).wert;
      return wert === null ? null : { wert: wert.toString(), direkt: null, anzahl: vollstaendig.length };
    };
    const [ist, plan, forecast] = szenarien.map(szenarioWert);
    return { periodeBeginn: zeitraum.beginn, periodeEnde: zeitraum.ende, ist: ist ?? null, plan: plan ?? null, forecast: forecast ?? null };
  }).filter((p) => p.ist || p.plan || p.forecast);
}
