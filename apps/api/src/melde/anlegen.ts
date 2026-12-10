import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, sql } from "drizzle-orm";
import { ladeDefinition, meldeZeitraum, werteAus, type Rhythmus } from "@carraway/berichte";
import { foerderprogramm, fonds, meldeAktivierung, meldeDefinition, meldeLauf, meldeWert, type MeldeLauf } from "@carraway/db";
import { ladeFreigabestufen } from "../berichte/vorlagen";
import { Fachfehler } from "../fehler";
import { geltendeVersion } from "../routen/meldewesen";
import type { Protokollant } from "../schreiben";
import type { Tx } from "../zeitlimit";
import { BEWERTUNGSTABELLE, ergaenzeBewertungstabelle, nurFreigegebeneQuellen, pruefeStichtagsbewertungen } from "./bewertungen";
import { ladeWerte, schnappschussVon } from "./lauf";
import { ladeAuswertungsEingabe } from "./quellen";

/** Eingabe zum Anlegen eines Laufs (HTTP und Demo teilen sich diesen Weg). */
export interface NeuerLaufEingabe {
  fondsId: string;
  definition: string;
  version?: number | undefined;
  jahr?: number | undefined;
  nummer?: number | undefined;
  stichtag?: string | undefined;
  sprache: "de" | "en";
  stand?: string | undefined;
  reuseUnchanged?: boolean | undefined;
}

/** Wissensstand „jetzt“, eine Millisekunde aufgerundet (Zeitstempel der Datenbank haben Mikrosekunden). */
const jetzt = () => new Date(Date.now() + 1);

const fehlerhaft = (feld: string, code: string, meldung: string) => new Fachfehler(400, "invalid_input", "The input is invalid.", { felder: [{ feld, code, meldung }] });

async function versionOderNull(tx: Tx, schluessel: string, version: number) {
  const [d] = await tx.select().from(meldeDefinition).where(and(eq(meldeDefinition.schluessel, schluessel), eq(meldeDefinition.version, version)));
  return d ?? null;
}

/**
 * Legt einen Meldelauf an und rechnet ihn: Definition (die Version, die am Ende des Zeitraums gilt), Fonds, Zeitraum, Wissensstand. Die Definition muss für den
 * Fonds aktiviert sein. Gibt es für Fonds, Definition und Zeitraum schon einen Lauf, ist der neue die nächste Fassung; Eingaben von Hand der letzten Fassung werden übernommen.
 */
export async function legeLaufAn(tx: Tx, protokoll: Protokollant, e: NeuerLaufEingabe): Promise<MeldeLauf> {
  const [f] = await tx.select().from(fonds).where(eq(fonds.id, e.fondsId));
  if (!f) throw new Fachfehler(404, "fund_not_found", "Fund not found.");
  const [aktiv] = await tx.select().from(meldeAktivierung).where(and(eq(meldeAktivierung.fondsId, e.fondsId), eq(meldeAktivierung.schluessel, e.definition)));
  if (!aktiv) throw new Fachfehler(409, "reporting_definition_not_activated", "The reporting definition is not activated for this fund.", { schluessel: e.definition });

  // Rhythmus kennt die Definition; der Zeitraum hängt von ihm ab. Die Version wird zum Ende des Zeitraums bestimmt, deshalb zuerst eine Version des Schlüssels lesen.
  const { rows: rhythmusZeile } = await tx.execute<{ rhythmus: Rhythmus }>(sql`SELECT rhythmus FROM melde_definition WHERE schluessel = ${e.definition} ORDER BY version DESC LIMIT 1`);
  const rhythmus = rhythmusZeile[0]?.rhythmus;
  if (!rhythmus) throw new Fachfehler(404, "reporting_definition_not_found", "Reporting definition not found.", { schluessel: e.definition });
  const periode = meldeZeitraum(rhythmus, { jahr: e.jahr, nummer: e.nummer, stichtag: e.stichtag });
  if (!periode) throw new Fachfehler(400, "reporting_period_invalid", "The period does not match the frequency of the definition.", { rhythmus });

  const gewaehlt = e.version ? await versionOderNull(tx, e.definition, e.version) : await geltendeVersion(tx, e.definition, periode.ende);
  if (!gewaehlt) throw new Fachfehler(409, "reporting_definition_not_valid", "There is no valid version of the definition for this period.", { schluessel: e.definition, ende: periode.ende });
  if (gewaehlt.format === "xml") throw new Fachfehler(409, "reporting_format_not_supported", "Generation for the xml format is not available yet.", { format: "xml" });
  const definition = ladeDefinition(gewaehlt.definition);
  const inhalt = gewaehlt.schluessel === BEWERTUNGSTABELLE && gewaehlt.version === 1
    ? await ergaenzeBewertungstabelle(tx, definition, e.fondsId, periode.ende) : definition;

  const interneTabelle = gewaehlt.schluessel === BEWERTUNGSTABELLE && inhalt.interneBewertungstabelle;
  if (interneTabelle) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`valuation-export:${e.fondsId}:${periode.kennung}`}, 0))`);
  }
  const standVorgabe = e.stand ? new Date(e.stand) : null;
  if (standVorgabe && standVorgabe.getTime() > Date.now()) throw fehlerhaft("stand", "knowledge_date_in_future", "The knowledge date must not be in the future");
  const stand = standVorgabe ?? jetzt();

  const [programm] = aktiv.foerderprogrammId ? await tx.select().from(foerderprogramm).where(eq(foerderprogramm.id, aktiv.foerderprogrammId)) : [];

  const vorherige = await tx
    .select()
    .from(meldeLauf)
    .where(and(eq(meldeLauf.fondsId, e.fondsId), eq(meldeLauf.definitionSchluessel, e.definition), eq(meldeLauf.periodeKennung, periode.kennung)))
    .orderBy(desc(meldeLauf.fassung))
    .limit(1);
  const vorgaenger = vorherige[0] ?? null;
  const alteWerte = vorgaenger ? await ladeWerte(tx, vorgaenger.id) : [];
  const manuell: Record<string, string | null> = {};
  // Übernommene Eingaben behalten ihren Urheber (Vier-Augen: wer sie eingegeben hat, darf auch die neue Fassung nicht freigeben).
  const urheber = new Map<string, string | null>();
  if (vorgaenger) {
    for (const w of alteWerte) {
      if (!w.manuell) continue;
      manuell[w.schluessel] = w.wert;
      urheber.set(w.schluessel, w.geaendertVon);
    }
  }

  const eingabe = await ladeAuswertungsEingabe(tx, { fondsId: e.fondsId, programm: programm ? { id: programm.id, schluessel: programm.schluessel, bezeichnung: programm.bezeichnung } : null, definition: inhalt, periode, stand: stand.toISOString(), manuell, sprache: e.sprache });
  if (interneTabelle) eingabe.beteiligungen = eingabe.beteiligungen.filter((b) => b.status !== "exit");
  const ergebnis = werteAus(eingabe);
  const bewertungsbefunde = await pruefeStichtagsbewertungen(tx, eingabe, ergebnis.werte, stand);
  const stufen = inhalt.interneBewertungstabelle && nurFreigegebeneQuellen(inhalt)
    ? [] : await ladeFreigabestufen(tx, e.fondsId);

  if (e.reuseUnchanged && interneTabelle && vorgaenger) {
    const [vergleich] = vorgaenger.sprache === e.sprache ? [vorgaenger] : await tx.select().from(meldeLauf)
      .where(and(eq(meldeLauf.fondsId, e.fondsId), eq(meldeLauf.definitionId, gewaehlt.id),
        eq(meldeLauf.periodeKennung, periode.kennung), eq(meldeLauf.sprache, e.sprache)))
      .orderBy(desc(meldeLauf.fassung)).limit(1);
    if (vergleich?.definitionId === gewaehlt.id && vergleich.foerderprogrammId === (programm?.id ?? null)
      && vergleich.standVorgabe?.getTime() === standVorgabe?.getTime()) {
      const alt = schnappschussVon(vergleich);
      const werte = (vergleich.id === vorgaenger.id ? alteWerte : await ladeWerte(tx, vergleich.id))
        .map(({ schluessel, art, reihenfolge, wert, herkunft, manuell }) => ({ schluessel, art, reihenfolge, wert, herkunft, manuell }));
      if (isDeepStrictEqual(alt.inhalt, inhalt) && isDeepStrictEqual(alt.bewertungsbefunde, bewertungsbefunde)
        && isDeepStrictEqual(werte, ergebnis.werte)) return vergleich;
    }
  }

  const [lauf] = await tx
    .insert(meldeLauf)
    .values({
      fondsId: e.fondsId,
      foerderprogrammId: programm?.id ?? null,
      definitionId: gewaehlt.id,
      definitionSchluessel: gewaehlt.schluessel,
      definitionVersion: gewaehlt.version,
      definition: { meta: { schluessel: gewaehlt.schluessel, version: gewaehlt.version, bezeichnungDe: gewaehlt.bezeichnungDe, bezeichnungEn: gewaehlt.bezeichnungEn, herausgeber: gewaehlt.herausgeber, rhythmus: gewaehlt.rhythmus, format: gewaehlt.format }, inhalt, bewertungsbefunde },
      format: gewaehlt.format,
      sprache: e.sprache,
      periodeArt: gewaehlt.rhythmus,
      periodeKennung: periode.kennung,
      periodeBeginn: periode.beginn,
      periodeEnde: periode.ende,
      fassung: (vorgaenger?.fassung ?? 0) + 1,
      vorgaengerId: vorgaenger?.id ?? null,
      standVorgabe,
      stand,
      freigabestufen: stufen,
      erstelltVon: protokoll.akteur,
    })
    .returning();
  for (let i = 0; i < ergebnis.werte.length; i += 500) {
    await tx.insert(meldeWert).values(
      ergebnis.werte.slice(i, i + 500).map((w) => ({
        laufId: lauf!.id,
        schluessel: w.schluessel,
        art: w.art,
        reihenfolge: w.reihenfolge,
        wert: w.wert,
        herkunft: w.herkunft,
        manuell: w.manuell,
        geaendertVon: w.manuell && w.wert !== null ? (urheber.get(w.schluessel) ?? protokoll.akteur) : null,
      })),
    );
  }
  // `fondsId` im Stand ordnet die Zeile im Änderungsprotokoll dem Fonds zu.
  const { definition: _d, ...stand_ } = lauf!;
  await protokoll("anlegen", "melde_lauf", lauf!.id, null, { ...stand_, fondsId: e.fondsId, werte: ergebnis.werte.length });
  return lauf!;
}
