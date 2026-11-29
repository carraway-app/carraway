CREATE TABLE "bericht_ki_freigabe" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bericht_id" uuid NOT NULL,
	"funktion" text NOT NULL,
	"empfaenger" text NOT NULL,
	"freigegeben_von" text NOT NULL,
	"freigegeben_von_name" text,
	"freigegeben_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vorgang_zuordnung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fonds_id" uuid NOT NULL,
	"vorgang_id" uuid NOT NULL,
	"quelle_art" text NOT NULL,
	"quelle_schluessel" text NOT NULL,
	"beleg_id" uuid,
	"valuta" date NOT NULL,
	"betrag" numeric(18, 2) NOT NULL,
	"gruende" jsonb NOT NULL,
	"bestaetigt_von" text NOT NULL,
	"bestaetigt_von_name" text,
	"bestaetigt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vorgang_zuordnung_quelle_art" CHECK ("vorgang_zuordnung"."quelle_art" IN ('bankumsatz', 'beleg')),
	CONSTRAINT "vorgang_zuordnung_beleg" CHECK (("vorgang_zuordnung"."quelle_art" = 'beleg') = ("vorgang_zuordnung"."beleg_id" IS NOT NULL)),
	CONSTRAINT "vorgang_zuordnung_betrag" CHECK ("vorgang_zuordnung"."betrag" > 0)
);
--> statement-breakpoint
ALTER TABLE "bericht_ki_freigabe" ADD CONSTRAINT "bericht_ki_freigabe_bericht_id_bericht_id_fk" FOREIGN KEY ("bericht_id") REFERENCES "public"."bericht"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorgang_zuordnung" ADD CONSTRAINT "vorgang_zuordnung_fonds_id_fonds_id_fk" FOREIGN KEY ("fonds_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorgang_zuordnung" ADD CONSTRAINT "vorgang_zuordnung_vorgang_id_vorgang_id_fk" FOREIGN KEY ("vorgang_id") REFERENCES "public"."vorgang"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorgang_zuordnung" ADD CONSTRAINT "vorgang_zuordnung_beleg_id_beleg_id_fk" FOREIGN KEY ("beleg_id") REFERENCES "public"."beleg"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bericht_ki_freigabe_uq" ON "bericht_ki_freigabe" USING btree ("bericht_id","funktion","empfaenger");--> statement-breakpoint
CREATE INDEX "bericht_ki_freigabe_bericht_idx" ON "bericht_ki_freigabe" USING btree ("bericht_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vorgang_zuordnung_quelle_uq" ON "vorgang_zuordnung" USING btree ("fonds_id","quelle_art","quelle_schluessel");--> statement-breakpoint
CREATE INDEX "vorgang_zuordnung_vorgang_idx" ON "vorgang_zuordnung" USING btree ("vorgang_id");--> statement-breakpoint
CREATE INDEX "vorgang_zuordnung_fonds_idx" ON "vorgang_zuordnung" USING btree ("fonds_id");