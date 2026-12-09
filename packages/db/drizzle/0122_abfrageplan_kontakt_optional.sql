ALTER TABLE "kennzahl_abfrage_plan" DROP CONSTRAINT "kennzahl_abfrage_plan_person_id_person_id_fk";
--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_plan" ALTER COLUMN "person_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_plan" ADD CONSTRAINT "kennzahl_abfrage_plan_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;