CREATE TABLE "beteiligung_kennzahl_auswahl" (
	"beteiligung_id" uuid NOT NULL,
	"schluessel" text NOT NULL,
	"angefordert" boolean NOT NULL,
	CONSTRAINT "beteiligung_kennzahl_auswahl_beteiligung_id_schluessel_pk" PRIMARY KEY("beteiligung_id","schluessel")
);
--> statement-breakpoint
ALTER TABLE "beteiligung_kennzahl_auswahl" ADD CONSTRAINT "beteiligung_kennzahl_auswahl_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE cascade ON UPDATE no action;