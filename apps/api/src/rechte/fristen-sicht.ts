import { sql, type SQL } from "drizzle-orm";
import { hatBereichSql } from "./aufloesung";

/**
 * Sicht auf die Wiedervorlagen, die aus bestätigten Vertragsfristen entstanden sind (Termin am Fristtag und Erinnerung, Tabelle `vertragsfrist`). Eine solche Aktivität hängt nur am Unternehmen, nicht an einem
 * Fonds; wer Aktivitäten des Unternehmens lesen darf, sieht sie deshalb nicht ohne Weiteres. Die Bedingung gilt bei jedem Abruf (Listen, Wiedervorlagen, Kalenderabonnement) gegen das aktuelle Ziel und das aktuelle Dokument:
 * Eine Aktivität ohne Frist bleibt sichtbar; eine Fristaktivität nur, wenn das Dokument noch aktiv ist und die Person an einem Fonds, der das Ziel (die Beteiligung, sonst das Unternehmen) hält, den Bereich Kontakte
 * sieht und das Dokument lesen darf (ein vertrauliches Dokument verlangt dort Verwalter im Bereich Dokumente). Globale Verwalter sehen alles.
 * `benutzerId` ist die ID der lesenden Person (Spalte oder Wert), `aktivitaetId` die Spalte der Aktivität.
 */
export function fristAktivitaetSichtbar(benutzerId: unknown, aktivitaetId: unknown): SQL {
  const bezug = sql`(vf.termin_aktivitaet_id = ${aktivitaetId} OR vf.erinnerung_aktivitaet_id = ${aktivitaetId})`;
  const fonds = sql`b.fonds_id`;
  return sql`(NOT EXISTS (SELECT 1 FROM vertragsfrist vf WHERE ${bezug})
    OR EXISTS (
      SELECT 1 FROM vertragsfrist vf JOIN dokument d ON d.id = vf.dokument_id AND d.status = 'aktiv'
      WHERE ${bezug} AND (
        EXISTS (SELECT 1 FROM benutzer g WHERE g.id = ${benutzerId} AND g.global_verwalter)
        OR EXISTS (
          SELECT 1 FROM beteiligung b
          WHERE (b.id = vf.beteiligung_id OR (vf.beteiligung_id IS NULL AND b.organisation_id = vf.organisation_id))
            AND ${hatBereichSql(benutzerId, "kontakte", { fondsId: fonds })}
            AND CASE WHEN d.vertraulich THEN ${hatBereichSql(benutzerId, "dokumente", { fondsId: fonds, mindest: "verwalter" })} ELSE ${hatBereichSql(benutzerId, "dokumente", { fondsId: fonds })} END
        )
      )
    ))`;
}
