ALTER TYPE "public"."auslesung_art" ADD VALUE 'vertragsfristen';--> statement-breakpoint
ALTER TYPE "public"."auslesung_art" ADD VALUE 'konditionspruefung';--> statement-breakpoint
ALTER TYPE "public"."auslesung_art" ADD VALUE 'pitchanfrage';--> statement-breakpoint
CREATE TABLE "deal_vorschlag" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"aktivitaet_id" uuid,
	"dokument_id" uuid,
	"auslesung_id" uuid,
	"organisation_id" uuid,
	"status" text DEFAULT 'offen' NOT NULL,
	"deal_id" uuid,
	"angelegt_von" uuid NOT NULL,
	"entschieden_von" uuid,
	"entschieden_am" timestamp with time zone,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deal_vorschlag_status" CHECK ("deal_vorschlag"."status" IN ('offen', 'uebernommen', 'verworfen')),
	CONSTRAINT "deal_vorschlag_deal_nur_uebernommen" CHECK (("deal_vorschlag"."status" = 'uebernommen') = ("deal_vorschlag"."deal_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "vertragsfrist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dokument_id" uuid NOT NULL,
	"auslesung_id" uuid NOT NULL,
	"schluessel" text NOT NULL,
	"art" text NOT NULL,
	"datum" date NOT NULL,
	"bezeichnung" text NOT NULL,
	"seite" integer NOT NULL,
	"zitat" text NOT NULL,
	"organisation_id" uuid NOT NULL,
	"beteiligung_id" uuid,
	"vorlauf_tage" integer,
	"zustaendig" uuid,
	"termin_aktivitaet_id" uuid,
	"erinnerung_aktivitaet_id" uuid,
	"bestaetigt_von" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vertragsfrist_art" CHECK ("vertragsfrist"."art" IN ('wandlungsfrist', 'zinsstichtag', 'meilenstein', 'kuendigungsrecht')),
	CONSTRAINT "vertragsfrist_vorlauf" CHECK ("vertragsfrist"."vorlauf_tage" IS NULL OR ("vertragsfrist"."vorlauf_tage" >= 1 AND "vertragsfrist"."vorlauf_tage" <= 365))
);
--> statement-breakpoint
ALTER TABLE "auslesung" ADD COLUMN "herkunft" text;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_aktivitaet_id_aktivitaet_id_fk" FOREIGN KEY ("aktivitaet_id") REFERENCES "public"."aktivitaet"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_auslesung_id_auslesung_id_fk" FOREIGN KEY ("auslesung_id") REFERENCES "public"."auslesung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_vorschlag" ADD CONSTRAINT "deal_vorschlag_entschieden_von_benutzer_id_fk" FOREIGN KEY ("entschieden_von") REFERENCES "public"."benutzer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_auslesung_id_auslesung_id_fk" FOREIGN KEY ("auslesung_id") REFERENCES "public"."auslesung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_zustaendig_benutzer_id_fk" FOREIGN KEY ("zustaendig") REFERENCES "public"."benutzer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_termin_aktivitaet_id_aktivitaet_id_fk" FOREIGN KEY ("termin_aktivitaet_id") REFERENCES "public"."aktivitaet"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vertragsfrist" ADD CONSTRAINT "vertragsfrist_erinnerung_aktivitaet_id_aktivitaet_id_fk" FOREIGN KEY ("erinnerung_aktivitaet_id") REFERENCES "public"."aktivitaet"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deal_vorschlag_mail_uq" ON "deal_vorschlag" USING btree ("aktivitaet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deal_vorschlag_deal_uq" ON "deal_vorschlag" USING btree ("deal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vertragsfrist_beleg_uq" ON "vertragsfrist" USING btree ("dokument_id","schluessel");--> statement-breakpoint
CREATE INDEX "vertragsfrist_dokument_idx" ON "vertragsfrist" USING btree ("dokument_id");--> statement-breakpoint
CREATE INDEX "vertragsfrist_organisation_idx" ON "vertragsfrist" USING btree ("organisation_id","datum");