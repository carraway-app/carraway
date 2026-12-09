CREATE TABLE "kennzahl_abfrage_datei" (
	"abfrage_id" uuid NOT NULL,
	"dokument_id" uuid NOT NULL,
	CONSTRAINT "kennzahl_abfrage_datei_abfrage_id_dokument_id_pk" PRIMARY KEY("abfrage_id","dokument_id")
);
--> statement-breakpoint
CREATE TABLE "kennzahl_abfrage_plan" (
	"beteiligung_id" uuid PRIMARY KEY NOT NULL,
	"person_id" uuid NOT NULL,
	"periodizitaet" text NOT NULL,
	"faellig_tage" integer NOT NULL,
	"sprache" text NOT NULL,
	"aktiv" boolean DEFAULT true NOT NULL,
	"letzte_periode_ende" date,
	CONSTRAINT "kennzahl_abfrage_plan_faellig" CHECK ("kennzahl_abfrage_plan"."faellig_tage" between 1 and 28),
	CONSTRAINT "kennzahl_abfrage_plan_periodizitaet" CHECK ("kennzahl_abfrage_plan"."periodizitaet" in ('monthly', 'quarterly')),
	CONSTRAINT "kennzahl_abfrage_plan_sprache" CHECK ("kennzahl_abfrage_plan"."sprache" in ('de', 'en'))
);
--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage" ADD COLUMN "mail_person_id" uuid;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage" ADD COLUMN "erinnert_am" date;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_datei" ADD CONSTRAINT "kennzahl_abfrage_datei_abfrage_id_kennzahl_abfrage_id_fk" FOREIGN KEY ("abfrage_id") REFERENCES "public"."kennzahl_abfrage"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_datei" ADD CONSTRAINT "kennzahl_abfrage_datei_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_plan" ADD CONSTRAINT "kennzahl_abfrage_plan_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_plan" ADD CONSTRAINT "kennzahl_abfrage_plan_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kennzahl_abfrage_datei_dokument_idx" ON "kennzahl_abfrage_datei" USING btree ("dokument_id");--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage" ADD CONSTRAINT "kennzahl_abfrage_mail_person_id_person_id_fk" FOREIGN KEY ("mail_person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kennzahl_abfrage_erinnerung_idx" ON "kennzahl_abfrage" USING btree ("faellig_am") WHERE "kennzahl_abfrage"."status" = 'offen' AND "kennzahl_abfrage"."mail_person_id" IS NOT NULL AND "kennzahl_abfrage"."erinnert_am" IS NULL;