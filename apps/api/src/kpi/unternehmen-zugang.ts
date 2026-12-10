import { and, eq, exists, isNull, or, sql } from "drizzle-orm";
import { beteiligung, beschaeftigung, kontaktrolle, organisation, person, unternehmenZugang } from "@carraway/db";
import type { Tx } from "../zeitlimit";

export const normalisierteAdresse = sql<string>`public.unternehmen_portal_email(${person.email})`;
export const aktiveOrganisation = and(isNull(organisation.archiviertAm), isNull(organisation.zusammengefuehrtIn));

/** Aktuelle Kontaktperson des Unternehmens laut Kontaktdaten. */
export function kontaktAmUnternehmen(tx: Tx) {
  const heute = sql`(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Berlin')::date`;
  return and(
    isNull(person.archiviertAm), isNull(person.zusammengefuehrtIn),
    or(
      eq(person.organisationId, beteiligung.organisationId),
      exists(tx.select({ id: beschaeftigung.id }).from(beschaeftigung).where(and(
        eq(beschaeftigung.personId, person.id), eq(beschaeftigung.organisationId, beteiligung.organisationId),
        sql`(${beschaeftigung.von} IS NULL OR ${beschaeftigung.von} <= ${heute})`,
        sql`(${beschaeftigung.bis} IS NULL OR ${beschaeftigung.bis} >= ${heute})`,
      ))),
      exists(tx.select({ id: kontaktrolle.id }).from(kontaktrolle).where(and(
        eq(kontaktrolle.personId, person.id), eq(kontaktrolle.organisationId, beteiligung.organisationId),
        sql`(${kontaktrolle.von} IS NULL OR ${kontaktrolle.von} <= ${heute})`,
        sql`(${kontaktrolle.bis} IS NULL OR ${kontaktrolle.bis} >= ${heute})`,
      ))),
    ),
  );
}

export function aktuelleZugaenge(tx: Tx) {
  return tx.select({
    id: unternehmenZugang.id,
    beteiligungId: beteiligung.id,
    unternehmen: organisation.name,
  }).from(unternehmenZugang)
    .innerJoin(person, eq(person.id, unternehmenZugang.personId))
    .innerJoin(beteiligung, eq(beteiligung.id, unternehmenZugang.beteiligungId))
    .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId));
}

export function aktiverZugang(tx: Tx) {
  return and(aktiveOrganisation, kontaktAmUnternehmen(tx),
    eq(unternehmenZugang.organisationId, beteiligung.organisationId), eq(unternehmenZugang.email, normalisierteAdresse));
}
