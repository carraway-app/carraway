CREATE TABLE "bewertungsreferenz" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"beteiligung_id" uuid NOT NULL,
	"stichtag" date NOT NULL,
	"wert" numeric(18, 2),
	"herkunft" text NOT NULL,
	"begruendung" text NOT NULL,
	"rundenpruefung" jsonb,
	"erstellt_von" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bewertungsrichtlinie" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer GENERATED ALWAYS AS IDENTITY (sequence name "bewertungsrichtlinie_version_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"kriterien" jsonb NOT NULL,
	"rundenpruefpunkte" jsonb NOT NULL,
	"erstellt_von" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bewertungsrichtlinie_version_unique" UNIQUE("version")
);
--> statement-breakpoint
ALTER TABLE "bewertung" ADD COLUMN "bogen" jsonb;--> statement-breakpoint
ALTER TABLE "bewertungsreferenz" ADD CONSTRAINT "bewertungsreferenz_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bewertungsreferenz_beteiligung_idx" ON "bewertungsreferenz" USING btree ("beteiligung_id","stichtag");--> statement-breakpoint
CREATE FUNCTION bewertungsbogen_schutz() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'entwurf' AND NEW.bogen IS DISTINCT FROM OLD.bogen THEN
    RAISE EXCEPTION 'Ein abgeschlossener Bewertungsbogen wird nicht geändert' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER bewertungsbogen_schutz BEFORE UPDATE OF bogen ON bewertung
  FOR EACH ROW EXECUTE FUNCTION bewertungsbogen_schutz();
