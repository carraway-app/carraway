CREATE TYPE "public"."mail_kanal" AS ENUM('mandant', 'betreiber');--> statement-breakpoint
CREATE TABLE "mandant_mail" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"host" text NOT NULL,
	"port" integer NOT NULL,
	"tls" text NOT NULL,
	"benutzer" text,
	"passwort_verschluesselt" text,
	"absender" text NOT NULL,
	"absender_name" text,
	CONSTRAINT "mandant_mail_installation" CHECK ("mandant_mail"."id" = 1),
	CONSTRAINT "mandant_mail_port" CHECK ("mandant_mail"."port" BETWEEN 1 AND 65535),
	CONSTRAINT "mandant_mail_tls" CHECK ("mandant_mail"."tls" IN ('tls', 'starttls', 'keine'))
);
--> statement-breakpoint
ALTER TABLE "mail_auftrag" ADD COLUMN "kanal" "mail_kanal" DEFAULT 'mandant' NOT NULL;--> statement-breakpoint
-- Frühere Einladungen teilten eine Vorlage. Die Bestätigung des Betreibervorgangs
-- und der Auftrag haben durch now() denselben Transaktionszeitpunkt.
UPDATE mail_auftrag m SET kanal = 'betreiber'
WHERE vorlage = 'passwort_zuruecksetzen' OR (
  vorlage = 'einladung' AND bezug_art = 'benutzer' AND (
    erstellt_von = 'operator' OR EXISTS (
      SELECT FROM aenderung a WHERE a.tabelle = 'benutzer'
        AND a.datensatz_id::text = m.bezug_id AND a.am = m.erstellt_am
        AND a.aktion = 'administrator_confirmed'
    )
  )
);
