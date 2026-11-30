CREATE TABLE "einrichtung_zustand" (
	"benutzer_id" uuid PRIMARY KEY NOT NULL,
	"ausgeblendet_bis" timestamp with time zone,
	"geschlossen" boolean DEFAULT false NOT NULL,
	"willkommen_gesehen" boolean DEFAULT false NOT NULL,
	"aktualisiert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "einrichtung_zustand" ADD CONSTRAINT "einrichtung_zustand_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;