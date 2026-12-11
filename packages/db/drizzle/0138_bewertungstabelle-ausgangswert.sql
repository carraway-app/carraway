-- Die mitgelieferte interne Bewertungstabelle nennt die Spalte wie die Oberfläche „Ausgangswert“ (bisher „Referenzwert“). Das Feld `referenzwert` bleibt.
-- Läufe tragen ihre eigene Kopie der Definition; bereits berechnete Läufe ändern sich nicht.
ALTER TABLE "melde_definition" DISABLE TRIGGER "melde_definition_schutz";--> statement-breakpoint
UPDATE "melde_definition"
SET "definition" = replace(replace("definition"::text, '"de": "Referenzwert"', '"de": "Ausgangswert"'), '"en": "Reference value"', '"en": "Starting value"')::jsonb
WHERE "schluessel" = 'bewertungstabelle' AND "definition"::text LIKE '%"de": "Referenzwert"%';--> statement-breakpoint
ALTER TABLE "melde_definition" ENABLE TRIGGER "melde_definition_schutz";
