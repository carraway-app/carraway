import { asc, inArray } from "drizzle-orm";
import { benutzer, fonds, type Db, type DbTransaktion } from "../index";
import { schreibeDemoCrmNachZugaengen } from "./crm";
import { schreibeDemoDachfonds } from "./dachfonds";
import { schreibeDemoPortfolio } from "./portfolio";
import type { DemoSprache } from "./texte";
import { schreibeDemoWaehrung } from "./waehrung";
import { DEMO_ZUGAENGE, schreibeDemoZugaenge, type DemoAnmeldedaten } from "./zugaenge";
import type { Demodaten } from "./erzeuge";

export async function vervollstaendigeDemodaten(db: Db | DbTransaktion, daten: Demodaten, sprache: DemoSprache,
  anmeldung?: { geheimnis: string; zugaenge: DemoAnmeldedaten }) {
  const fondsIds = (await db.select({ id: fonds.id }).from(fonds).orderBy(asc(fonds.vintage), asc(fonds.name))).map(f => f.id);
  const investorIds = daten.organisationen.filter(o => o.art === "investor").map(o => o.id);
  await schreibeDemoZugaenge(db, fondsIds, anmeldung?.geheimnis, investorIds, anmeldung?.zugaenge);
  // Gemeinsame Ansichten und Zuständigkeiten im CRM brauchen die Benutzer.
  const intern = (anmeldung?.zugaenge.intern ?? DEMO_ZUGAENGE).slice(0, 3);
  const personen = await db.select({ id: benutzer.id, email: benutzer.email }).from(benutzer).where(inArray(benutzer.email, intern.map(z => z.email)));
  const nachEmail = new Map(personen.map(p => [p.email, p.id]));
  const verwalterin = nachEmail.get(intern.find(z => z.globalVerwalter)!.email);
  if (verwalterin) await schreibeDemoCrmNachZugaengen(db, { besitzerId: verwalterin, betreuerIds: intern.flatMap(z => nachEmail.get(z.email) ?? []), sprache });
  await schreibeDemoWaehrung(db, { sprache });
  await schreibeDemoPortfolio(db);
  await schreibeDemoDachfonds(db, { sprache });
}
