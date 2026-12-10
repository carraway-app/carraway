ALTER TABLE "fonds" ADD COLUMN "anschrift" text;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "bank_kontoinhaber" text;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "bank_name" text;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "bank_iban" text;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "bank_bic" text;--> statement-breakpoint
ALTER TABLE "fonds_bewegung" ADD COLUMN "positionen" jsonb;--> statement-breakpoint
-- Bestehende Fonds haben noch keine Bankverbindung: Mitteilungen zu Abrufen verlangen sie erst nach dem Eintrag in den Fondsdaten.
-- Bestehende Bewegungen bleiben ohne Aufschlüsselung; ihre Mitteilungen zeigen eine Position mit dem ganzen Betrag.
SELECT 1;
