CREATE TABLE "ki_nutzung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	"mandant" uuid,
	"funktion" text NOT NULL,
	"stufe" text NOT NULL,
	"anbieter" text NOT NULL,
	"region" text,
	"modell" text NOT NULL,
	"tokens_ein" integer,
	"tokens_aus" integer,
	"dauer_ms" integer NOT NULL,
	"status" text NOT NULL,
	"fehler_code" text,
	CONSTRAINT "ki_nutzung_status" CHECK ("ki_nutzung"."status" IN ('ok', 'fehler', 'rate_limit', 'abbruch')),
	CONSTRAINT "ki_nutzung_tokens" CHECK (("ki_nutzung"."tokens_ein" IS NULL OR "ki_nutzung"."tokens_ein" >= 0) AND ("ki_nutzung"."tokens_aus" IS NULL OR "ki_nutzung"."tokens_aus" >= 0) AND "ki_nutzung"."dauer_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ki_tarif" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"anbieter" text NOT NULL,
	"modell" text NOT NULL,
	"gueltig_ab" date NOT NULL,
	"preis_ein_pro_million" numeric(14, 4) NOT NULL,
	"preis_aus_pro_million" numeric(14, 4) NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ki_tarif_preise" CHECK ("ki_tarif"."preis_ein_pro_million" >= 0 AND "ki_tarif"."preis_aus_pro_million" >= 0)
);
--> statement-breakpoint
CREATE INDEX "ki_nutzung_zeitpunkt_idx" ON "ki_nutzung" USING btree ("zeitpunkt");--> statement-breakpoint
CREATE INDEX "ki_nutzung_funktion_idx" ON "ki_nutzung" USING btree ("funktion","zeitpunkt");--> statement-breakpoint
CREATE UNIQUE INDEX "ki_tarif_modell_ab_idx" ON "ki_tarif" USING btree ("anbieter","modell","gueltig_ab");