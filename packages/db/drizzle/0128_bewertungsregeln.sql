DROP INDEX "bewertung_entwurf_uq";--> statement-breakpoint
ALTER TABLE "bewertung" ADD COLUMN "ereignisbewertung" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bewertung" ADD COLUMN "entwurf_urheber" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "bewertung" ADD COLUMN "freigaben" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "bewertungsrichtlinie" ADD COLUMN "niedrigere_rundenreferenz" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bewertungsrunde" ADD COLUMN "pruefpflicht" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bewertungsrunde" ADD COLUMN "kurz_memos" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "bewertungspruefung" jsonb;--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "bewertungsfreigaben" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "bewertung_entwurf_uq" ON "bewertung" USING btree ("beteiligung_id","stichtag") WHERE "bewertung"."status" = 'entwurf' AND NOT "bewertung"."ereignisbewertung";