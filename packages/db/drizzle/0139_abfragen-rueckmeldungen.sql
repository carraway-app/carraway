ALTER TABLE "fonds" ADD COLUMN "runway_warnung_monate" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "runway_kritisch_monate" integer DEFAULT 6 NOT NULL;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "quartalsfristen" jsonb;--> statement-breakpoint
ALTER TABLE "fonds" ADD CONSTRAINT "fonds_runway_schwellen" CHECK ("fonds"."runway_kritisch_monate" >= 1 AND "fonds"."runway_kritisch_monate" < "fonds"."runway_warnung_monate" AND "fonds"."runway_warnung_monate" <= 60);--> statement-breakpoint
-- Freitext zum Stand der Finanzierung (Issue #583): wird in der Kennzahlen-Abfrage zur Pflicht, wenn der Runway aus den eingetragenen Werten unter der Warnschwelle des Fonds liegt.
INSERT INTO "kennzahl_definition"
  ("schluessel", "katalog_version", "bezeichnung_de", "bezeichnung_en", "einheit", "typ", "kategorie", "periodizitaet", "aggregation", "pflicht", "reihenfolge", "gueltig_ab", "erlaeuterung_de", "erlaeuterung_en")
VALUES
  ('finanzierungsstand', 1, 'Stand der Finanzierung', 'Fundraising status', '', 'text', 'finanzen', 'quartal', 'stand', false, 45, '2026-01-01',
   'Laufende oder geplante Finanzierungsrunde, Gespräche mit Investoren und erwarteter Abschluss.',
   'Current or planned financing round, investor discussions and expected closing.')
ON CONFLICT ("schluessel", "katalog_version") DO NOTHING;
