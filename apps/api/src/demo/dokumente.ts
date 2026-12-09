import { asc, eq } from "drizzle-orm";
import { beteiligung, dokument, organisation, type Db, type DbTransaktion } from "@carraway/db";
import type { DemoSprache } from "@carraway/db/demo";
import type { Speicher } from "../berichte/speicher";
import { bereiteVor, legeDokumentAn, type Klassifikation } from "../dokumente/speichern";
import { schreibe } from "../schreiben";
import { beteiligungsvertragSeiten, bewertungsnachweisSeiten, erzeugeDemoPdf, registerauszugSeiten, wandeldarlehenSeiten } from "./vertraege";

/**
 * Demo-Dokumente: Beteiligungsvertrag, Wandeldarlehensvertrag, Bewertungsnachweis und ein Registerauszug (erfunden, mit Typst gesetzt), verknüpft mit Demo-Unternehmen,
 * damit sich der Weg der Auslesung mit dem regelbasierten Anbieter (`KI_ANBIETER=lokal`) zeigen lässt. Läuft nach `pnpm db:seed`
 * (`pnpm --filter @carraway/api demo:dokumente`); doppelte Läufe legen nichts doppelt an (gleicher SHA-256).
 */
export async function legeDemoDokumenteAn(db: Db | DbTransaktion, speicher: Speicher, sprache: DemoSprache = "de"): Promise<{ angelegt: string[]; vorhanden: string[] }> {
  const zeilen = await db
    .select({ id: beteiligung.id, instrument: beteiligung.instrument, organisationId: beteiligung.organisationId, name: organisation.name })
    .from(beteiligung)
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .orderBy(asc(organisation.name), asc(beteiligung.id));
  const wahl = (art: string[], ausser: string[] = []) => zeilen.find((z) => art.includes(z.instrument) && !ausser.includes(z.id)) ?? zeilen.find((z) => !ausser.includes(z.id));
  const runde = wahl(["offene_beteiligung"]);
  const darlehen = wahl(["wandeldarlehen", "darlehen"], runde ? [runde.id] : []);
  const bewertung = wahl(["offene_beteiligung", "stille_beteiligung"], [runde?.id, darlehen?.id].filter((x): x is string => !!x));
  const vorhaben: { titel: string; datei: string; klasse: Klassifikation; ziel: typeof runde; zielTyp?: "beteiligung" | "organisation"; pdf: Uint8Array }[] = [];
  const en = sprache === "en";
  const vertrag = en ? "Investment agreement" : "Beteiligungsvertrag";
  const wandel = en ? "Convertible loan agreement" : "Wandeldarlehensvertrag";
  const nachweis = en ? "Valuation statement" : "Bewertungsnachweis";
  const register = en ? "Register extract" : "Registerauszug";
  if (runde) vorhaben.push({ titel: vertrag, datei: en ? "series-a-investment-agreement.pdf" : "beteiligungsvertrag-serie-a.pdf", klasse: "vertrag", ziel: runde, pdf: erzeugeDemoPdf(beteiligungsvertragSeiten(sprache), vertrag, sprache) });
  if (darlehen) vorhaben.push({ titel: wandel, datei: en ? "convertible-loan.pdf" : "wandeldarlehensvertrag.pdf", klasse: "vertrag", ziel: darlehen, pdf: erzeugeDemoPdf(wandeldarlehenSeiten(sprache), wandel, sprache) });
  if (bewertung) vorhaben.push({ titel: nachweis, datei: en ? "valuation-statement.pdf" : "bewertungsnachweis.pdf", klasse: "bewertung", ziel: bewertung, pdf: erzeugeDemoPdf(bewertungsnachweisSeiten(sprache), nachweis, sprache) });

  // Ziel ist das Unternehmen selbst, damit aus dem Dokument ein Registereintrag angelegt werden kann.
  const auszugOrg = zeilen[0];
  if (auszugOrg) vorhaben.push({ titel: register, datei: en ? "register-extract.pdf" : "registerauszug.pdf", klasse: "sonstiges",
    ziel: { ...auszugOrg, id: auszugOrg.organisationId }, zielTyp: "organisation",
    pdf: erzeugeDemoPdf(registerauszugSeiten(`${auszugOrg.name} GmbH`, en ? "Example City" : "Beispielstadt", sprache), register, sprache) });

  const angelegt: string[] = [];
  const vorhanden: string[] = [];
  for (const v of vorhaben) {
    const vorbereitet = await bereiteVor(speicher, v.pdf, v.datei);
    const doppelt = await db.select({ id: dokument.id }).from(dokument).where(eq(dokument.sha256, vorbereitet.hash));
    if (doppelt.length > 0) {
      vorhanden.push(v.datei);
      continue;
    }
    await schreibe(db, "system", (tx, protokoll) =>
      legeDokumentAn(tx, protokoll, { id: "system", name: "Demo" }, vorbereitet, { klassifikation: v.klasse, vertraulich: false, ziele: [{ typ: v.zielTyp ?? "beteiligung", id: v.ziel!.id }] }),
    );
    angelegt.push(`${v.datei} → ${v.ziel!.name}`);
  }
  return { angelegt, vorhanden };
}
