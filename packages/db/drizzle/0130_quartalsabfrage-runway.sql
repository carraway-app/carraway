DROP INDEX "kennzahl_wert_abfrage_offen_uq";--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_position" DROP CONSTRAINT "kennzahl_abfrage_position_abfrage_id_definition_id_pk";--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_position" ADD COLUMN "monat_im_quartal" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_position" ADD CONSTRAINT "kennzahl_abfrage_position_abfrage_id_definition_id_monat_im_quartal_pk" PRIMARY KEY("abfrage_id","definition_id","monat_im_quartal");--> statement-breakpoint
CREATE UNIQUE INDEX "kennzahl_wert_abfrage_offen_uq" ON "kennzahl_wert" USING btree ("abfrage_id","definition_id","periode_beginn") WHERE "kennzahl_wert"."abfrage_id" IS NOT NULL AND "kennzahl_wert"."status" IN ('entwurf', 'eingereicht') AND "kennzahl_wert"."verworfen_am" IS NULL;--> statement-breakpoint
ALTER TABLE "kennzahl_abfrage_position" ADD CONSTRAINT "kennzahl_abfrage_position_monat" CHECK ("kennzahl_abfrage_position"."monat_im_quartal" BETWEEN 0 AND 3);
