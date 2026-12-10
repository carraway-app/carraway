ALTER TABLE "fonds" ADD COLUMN "wiederabruf_erlaubt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fonds_bewegung" ADD COLUMN "wiederabrufbar" numeric(18, 2);--> statement-breakpoint
-- Bestehende Fonds erlauben keinen Wiederabruf, bis die Einstellung gesetzt ist; bestehende Ausschüttungen bleiben ohne wieder abrufbaren Teil.
-- Offene Zusagen und Abrufrahmen ändern sich dadurch nicht.
SELECT 1;
