CREATE TABLE "beteiligung_kennzahl_schwellen" (
	"beteiligung_id" uuid NOT NULL,
	"schluessel" text NOT NULL,
	"schwellen" jsonb,
	CONSTRAINT "beteiligung_kennzahl_schwellen_beteiligung_id_schluessel_pk" PRIMARY KEY("beteiligung_id","schluessel")
);
--> statement-breakpoint
ALTER TABLE "kennzahl_definition" ADD COLUMN "schwellen" jsonb;--> statement-breakpoint
ALTER TABLE "beteiligung_kennzahl_schwellen" ADD CONSTRAINT "beteiligung_kennzahl_schwellen_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE cascade ON UPDATE no action;