import { Fachfehler } from "../fehler";
import { and, asc, eq, gt, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { beteiligung, kennzahlAbfrage, kennzahlAbfragePlan, person, type Db } from "@carraway/db";
import { kpiZeitraumAus } from "@carraway/rechenkern";
import { kennzahlEmpfaenger, sendeKennzahlLink } from "../mail/benachrichtigung";
import { mandantVerfuegbar, type MailKontext } from "../mail/kanaele";
import { legeKennzahlAbfrageAn, linkAntwort, neuesToken, TAGE_MS, tokenHash } from "../routen/kennzahlen";
import { heute, schreibe } from "../schreiben";
import { ohneToken } from "./wert";

export const KENNZAHL_ABFRAGEN = "kennzahl-abfragen";

export function letzteAbgeschlossenePeriode(tag: string, periodizitaet: "monthly" | "quarterly") {
  const jetzt = new Date(`${tag}T00:00:00Z`);
  if (periodizitaet === "monthly") {
    jetzt.setUTCDate(0);
    return kpiZeitraumAus(jetzt.toISOString().slice(0, 7))!;
  }
  const monatsindex = jetzt.getUTCMonth();
  jetzt.setUTCMonth(monatsindex - monatsindex % 3, 0);
  return kpiZeitraumAus(`${jetzt.getUTCFullYear()}-Q${Math.floor(jetzt.getUTCMonth() / 3) + 1}`)!;
}

const plusTage = (datum: string, anzahl: number) => new Date(Date.parse(`${datum}T00:00:00Z`) + anzahl * TAGE_MS).toISOString().slice(0, 10);

/** Wiederholungen und Erinnerungen teilen die normale Anfrage und den verschlüsselten Mail-Ausgangskorb. */
export async function verarbeiteKennzahlAbfragen(
  db: Db, mail: MailKontext, erinnerungen: boolean, tag = heute(),
) {
  const ergebnis = { angelegt: 0, erinnert: 0, fehler: 0 };
  if (!await mandantVerfuegbar(db, mail)) return ergebnis;

  const inDiesemLaufAngelegt = new Set<string>();
  for (const intervall of ["monthly", "quarterly"] as const) {
    const periode = letzteAbgeschlossenePeriode(tag, intervall);
    const plaene = await db.select({ id: kennzahlAbfragePlan.beteiligungId }).from(kennzahlAbfragePlan)
      .innerJoin(beteiligung, eq(beteiligung.id, kennzahlAbfragePlan.beteiligungId))
      .where(and(eq(kennzahlAbfragePlan.aktiv, true), eq(kennzahlAbfragePlan.periodizitaet, intervall), eq(beteiligung.status, "aktiv"),
        or(isNull(kennzahlAbfragePlan.letztePeriodeEnde), lt(kennzahlAbfragePlan.letztePeriodeEnde, periode.ende))));
    for (const { id } of plaene) {
      try {
        const neu = await schreibe(db, "system:kennzahl-abfrage", async (tx, protokoll) => {
          const [b] = await tx.select({ status: beteiligung.status, einstieg: beteiligung.erstinvestment }).from(beteiligung).where(eq(beteiligung.id, id)).for("share");
          if (b?.status !== "aktiv" || b.einstieg > periode.ende) return null;
          const [plan] = await tx.select().from(kennzahlAbfragePlan)
            .where(and(eq(kennzahlAbfragePlan.beteiligungId, id), eq(kennzahlAbfragePlan.aktiv, true),
              eq(kennzahlAbfragePlan.periodizitaet, intervall),
              or(isNull(kennzahlAbfragePlan.letztePeriodeEnde), lt(kennzahlAbfragePlan.letztePeriodeEnde, periode.ende))))
            .for("update");
          if (!plan?.personId || !await kennzahlEmpfaenger(tx, id, plan.personId)) return null;
          const [existiert] = await tx.select({ id: kennzahlAbfrage.id }).from(kennzahlAbfrage)
            .where(and(eq(kennzahlAbfrage.beteiligungId, id), eq(kennzahlAbfrage.art, "kennzahlen"),
              eq(kennzahlAbfrage.periodeBeginn, periode.beginn), eq(kennzahlAbfrage.periodeEnde, periode.ende)));
          const faelligNachPeriode = plusTage(periode.ende, plan.faelligTage);
          const fruehestens = plusTage(tag, 3);
          const faelligAm = faelligNachPeriode > fruehestens ? faelligNachPeriode : fruehestens;
          const anfrage = existiert ? null : await legeKennzahlAbfrageAn(tx, protokoll, id, {
            periodeBeginn: periode.beginn, periodeEnde: periode.ende, faelligAm,
            sprache: plan.sprache, empfaengerPersonId: plan.personId,
          }, neuesToken(), new Date(Date.now() + 30 * TAGE_MS), mail).catch((fehler: unknown) => {
            if (fehler instanceof Fachfehler && fehler.code === "metric_request_without_metrics") return null;
            throw fehler;
          });
          await tx.update(kennzahlAbfragePlan).set({ letztePeriodeEnde: periode.ende }).where(eq(kennzahlAbfragePlan.beteiligungId, id));
          return anfrage?.id ?? null;
        });
        if (neu) {
          inDiesemLaufAngelegt.add(neu);
          ergebnis.angelegt++;
        }
      } catch {
        ergebnis.fehler++;
      }
    }
  }

  if (!erinnerungen) return ergebnis;
  const offen = and(eq(kennzahlAbfrage.art, "kennzahlen"), eq(kennzahlAbfrage.status, "offen"), isNotNull(kennzahlAbfrage.mailPersonId),
    isNull(kennzahlAbfrage.erinnertAm), lt(kennzahlAbfrage.faelligAm, tag), gt(kennzahlAbfrage.faelligAm, plusTage(tag, -30)));
  const faellig = await db.select({ id: kennzahlAbfrage.id }).from(kennzahlAbfrage)
    .innerJoin(beteiligung, eq(beteiligung.id, kennzahlAbfrage.beteiligungId))
    .innerJoin(person, eq(person.id, kennzahlAbfrage.mailPersonId))
    .where(and(offen, eq(beteiligung.status, "aktiv"), eq(person.organisationId, beteiligung.organisationId),
      isNull(person.zusammengefuehrtIn), isNotNull(person.email), ne(person.email, "")))
    .orderBy(asc(kennzahlAbfrage.faelligAm), asc(kennzahlAbfrage.id));
  for (const { id } of faellig) {
    if (inDiesemLaufAngelegt.has(id)) continue;
    try {
      ergebnis.erinnert += await schreibe(db, "system:kennzahl-abfrage", async (tx, protokoll) => {
        const [a] = await tx.select().from(kennzahlAbfrage).where(and(eq(kennzahlAbfrage.id, id), offen)).for("update");
        if (!a?.mailPersonId) return 0;
        // Vom gültigen Link ist nur der Hash gespeichert. Die Erinnerung verweist auf die ursprüngliche Mail.
        const token = a.tokenAblauf.getTime() <= Date.now() ? neuesToken() : null;
        const ablauf = new Date(Date.now() + 30 * TAGE_MS);
        const [neu] = await tx.update(kennzahlAbfrage).set({
          erinnertAm: tag,
          ...(token ? { tokenHash: tokenHash(token), tokenAblauf: ablauf, tokenErzeugtAm: new Date() } : {}),
        })
          .where(eq(kennzahlAbfrage.id, id)).returning();
        await sendeKennzahlLink(tx, protokoll, mail, {
          abfrageId: id, beteiligungId: a.beteiligungId, personId: a.mailPersonId, sprache: a.sprache === "en" ? "en" : "de",
          linkPfad: token ? linkAntwort(token, ablauf).pfad : null, periodeBeginn: a.periodeBeginn, periodeEnde: a.periodeEnde, faelligAm: a.faelligAm,
          hinweis: a.hinweis, erinnerung: true,
        });
        await protokoll("erinnern", "kennzahl_abfrage", id, ohneToken(a), ohneToken(neu!));
        return 1;
      });
    } catch {
      ergebnis.fehler++;
    }
  }
  return ergebnis;
}
