CREATE TABLE "budget_fassung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"beteiligung_id" uuid NOT NULL,
	"dokument_id" uuid NOT NULL,
	"nummer" integer NOT NULL,
	"titel" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"erstellt_von" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geprueft_am" timestamp with time zone,
	"geprueft_von" text,
	CONSTRAINT "budget_fassung_status" CHECK ("budget_fassung"."status" IN ('draft', 'confirmed', 'discarded')),
	CONSTRAINT "budget_fassung_geprueft" CHECK (("budget_fassung"."status" = 'draft') = ("budget_fassung"."geprueft_am" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "kennzahl_wert" ADD COLUMN "budget_fassung_id" uuid;--> statement-breakpoint
ALTER TABLE "budget_fassung" ADD CONSTRAINT "budget_fassung_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_fassung" ADD CONSTRAINT "budget_fassung_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "budget_fassung_nummer_uq" ON "budget_fassung" USING btree ("beteiligung_id","nummer");--> statement-breakpoint
CREATE UNIQUE INDEX "budget_fassung_entwurf_uq" ON "budget_fassung" USING btree ("beteiligung_id") WHERE "budget_fassung"."status" = 'draft';--> statement-breakpoint
ALTER TABLE "kennzahl_wert" ADD CONSTRAINT "kennzahl_wert_budget_fassung_id_budget_fassung_id_fk" FOREIGN KEY ("budget_fassung_id") REFERENCES "public"."budget_fassung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kennzahl_wert_budget_idx" ON "kennzahl_wert" USING btree ("budget_fassung_id") WHERE "kennzahl_wert"."budget_fassung_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "kennzahl_wert" ADD CONSTRAINT "kennzahl_wert_budget" CHECK ("kennzahl_wert"."budget_fassung_id" IS NULL OR ("kennzahl_wert"."szenario" = 'plan' AND "kennzahl_wert"."quelle" = 'import' AND "kennzahl_wert"."abfrage_id" IS NULL));