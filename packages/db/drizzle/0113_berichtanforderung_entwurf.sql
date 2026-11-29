CREATE TABLE "bericht_anforderung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"beteiligung_id" uuid NOT NULL,
	"art" text NOT NULL,
	"periode_beginn" date NOT NULL,
	"periode_ende" date NOT NULL,
	"faellig_am" date NOT NULL,
	"sprache" text DEFAULT 'de' NOT NULL,
	"empfaenger_person_id" uuid,
	"status" text DEFAULT 'offen' NOT NULL,
	"erstversand_am" timestamp with time zone,
	"erinnerungen" integer DEFAULT 0 NOT NULL,
	"letzte_erinnerung_am" timestamp with time zone,
	"naechste_erinnerung_am" date,
	"dokument_id" uuid,
	"auslesung_id" uuid,
	"zugeordnet_von" text,
	"zugeordnet_am" timestamp with time zone,
	"beendet_von" text,
	"beendet_am" timestamp with time zone,
	"erstellt_von" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bericht_anforderung_art" CHECK ("bericht_anforderung"."art" IN ('kpi_bericht', 'abschluss')),
	CONSTRAINT "bericht_anforderung_status" CHECK ("bericht_anforderung"."status" IN ('offen', 'eingegangen', 'beendet')),
	CONSTRAINT "bericht_anforderung_zeitraum" CHECK ("bericht_anforderung"."periode_beginn" <= "bericht_anforderung"."periode_ende")
);
--> statement-breakpoint
CREATE TABLE "ki_entwurf" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"art" text NOT NULL,
	"schluessel" text NOT NULL,
	"fonds_id" uuid NOT NULL,
	"beteiligung_id" uuid,
	"bezug_id" uuid,
	"stichtag" date,
	"sprache" text DEFAULT 'de' NOT NULL,
	"status" text DEFAULT 'entwurf' NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"text_ki" text DEFAULT '' NOT NULL,
	"bearbeitet" boolean DEFAULT false NOT NULL,
	"belege" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pruefung" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"eingabe_hash" text NOT NULL,
	"quelle_entwurf_id" uuid,
	"anbieter" text,
	"modell" text,
	"erstellt_von" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"bearbeitet_von" text,
	"bearbeitet_am" timestamp with time zone,
	"freigegeben_von" text,
	"freigegeben_am" timestamp with time zone,
	CONSTRAINT "ki_entwurf_art" CHECK ("ki_entwurf"."art" IN ('abweichung', 'bewertungsmemo', 'berichtskommentar', 'uebersetzung', 'meldehinweis')),
	CONSTRAINT "ki_entwurf_status" CHECK ("ki_entwurf"."status" IN ('entwurf', 'offen', 'freigegeben', 'verworfen', 'veraltet'))
);
--> statement-breakpoint
ALTER TABLE "bericht_anforderung" ADD CONSTRAINT "bericht_anforderung_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_anforderung" ADD CONSTRAINT "bericht_anforderung_empfaenger_person_id_person_id_fk" FOREIGN KEY ("empfaenger_person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_anforderung" ADD CONSTRAINT "bericht_anforderung_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_anforderung" ADD CONSTRAINT "bericht_anforderung_auslesung_id_auslesung_id_fk" FOREIGN KEY ("auslesung_id") REFERENCES "public"."auslesung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ki_entwurf" ADD CONSTRAINT "ki_entwurf_fonds_id_fonds_id_fk" FOREIGN KEY ("fonds_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ki_entwurf" ADD CONSTRAINT "ki_entwurf_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ki_entwurf" ADD CONSTRAINT "ki_entwurf_quelle_entwurf_id_ki_entwurf_id_fk" FOREIGN KEY ("quelle_entwurf_id") REFERENCES "public"."ki_entwurf"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bericht_anforderung_zeitraum_uq" ON "bericht_anforderung" USING btree ("beteiligung_id","art","periode_beginn","periode_ende");--> statement-breakpoint
CREATE UNIQUE INDEX "bericht_anforderung_dokument_uq" ON "bericht_anforderung" USING btree ("dokument_id") WHERE "bericht_anforderung"."dokument_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "bericht_anforderung_status_idx" ON "bericht_anforderung" USING btree ("status","naechste_erinnerung_am");--> statement-breakpoint
CREATE UNIQUE INDEX "ki_entwurf_lebend_uq" ON "ki_entwurf" USING btree ("art","schluessel") WHERE "ki_entwurf"."status" <> 'verworfen';--> statement-breakpoint
CREATE INDEX "ki_entwurf_fonds_idx" ON "ki_entwurf" USING btree ("fonds_id","art");--> statement-breakpoint
CREATE INDEX "ki_entwurf_beteiligung_idx" ON "ki_entwurf" USING btree ("beteiligung_id");