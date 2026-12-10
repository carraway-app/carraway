CREATE TYPE "public"."kapitalbuchung_art" AS ENUM('fondsbewegung', 'fondsbewegung_storno', 'lp_zahlung', 'lp_zahlung_storno', 'fonds_kosten', 'fonds_kosten_storno');--> statement-breakpoint
CREATE TYPE "public"."kapitalbuchung_status" AS ENUM('entwurf', 'freigegeben', 'verworfen');--> statement-breakpoint
CREATE TABLE "kapitalbuchung_entwurf" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fonds_id" uuid NOT NULL,
	"art" "kapitalbuchung_art" NOT NULL,
	"status" "kapitalbuchung_status" DEFAULT 'entwurf' NOT NULL,
	"bezug_id" uuid,
	"eingabe" jsonb NOT NULL,
	"valuta" date NOT NULL,
	"betrag" numeric(18, 2),
	"pruefwerte" jsonb NOT NULL,
	"erstellt_von" text NOT NULL,
	"entwurf_urheber" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"freigaben" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ergebnis_id" uuid,
	"freigegeben_von" text,
	"freigegeben_am" timestamp with time zone,
	"verworfen_von" text,
	"verworfen_am" timestamp with time zone,
	"verwurf_grund" text,
	"erfasst_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kapitalbuchung_entwurf_freigabe" CHECK (("kapitalbuchung_entwurf"."status" = 'freigegeben') = ("kapitalbuchung_entwurf"."ergebnis_id" IS NOT NULL AND "kapitalbuchung_entwurf"."freigegeben_am" IS NOT NULL)),
	CONSTRAINT "kapitalbuchung_entwurf_verwurf" CHECK (("kapitalbuchung_entwurf"."status" = 'verworfen') = ("kapitalbuchung_entwurf"."verworfen_am" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "fonds" ADD COLUMN "kapitalfreigaben" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "kapitalbuchung_entwurf" ADD CONSTRAINT "kapitalbuchung_entwurf_fonds_id_fonds_id_fk" FOREIGN KEY ("fonds_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kapitalbuchung_entwurf_fonds_status_idx" ON "kapitalbuchung_entwurf" USING btree ("fonds_id","status");--> statement-breakpoint
CREATE INDEX "kapitalbuchung_entwurf_ergebnis_idx" ON "kapitalbuchung_entwurf" USING btree ("ergebnis_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kapitalbuchung_entwurf_storno_uq" ON "kapitalbuchung_entwurf" USING btree ("art","bezug_id") WHERE "kapitalbuchung_entwurf"."status" = 'entwurf' AND "kapitalbuchung_entwurf"."art" IN ('fondsbewegung_storno', 'lp_zahlung_storno', 'fonds_kosten_storno');
--> statement-breakpoint
-- Bestehende Kapitalbuchungen stehen bereits in fonds_bewegung, lp_zahlung und fonds_kosten und gelten damit als freigegeben.
-- Neue Entwürfe ordnet das Änderungsprotokoll ihrem Fonds zu.
CREATE OR REPLACE FUNCTION aenderung_fonds_von(tabelle text, datensatz uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE tabelle
    WHEN 'fonds' THEN datensatz
    WHEN 'periodensperre' THEN datensatz
    WHEN 'fonds_bewegung' THEN (SELECT x.fonds_id FROM fonds_bewegung x WHERE x.id = datensatz)
    WHEN 'fonds_zeichnung' THEN (SELECT x.fonds_id FROM fonds_zeichnung x WHERE x.id = datensatz)
    WHEN 'beteiligung' THEN (SELECT x.fonds_id FROM beteiligung x WHERE x.id = datensatz)
    WHEN 'vorgang' THEN (SELECT b.fonds_id FROM vorgang x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'meilenstein' THEN (SELECT b.fonds_id FROM tranche x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'tranche' THEN (SELECT b.fonds_id FROM tranche x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'instrument' THEN (SELECT b.fonds_id FROM instrument x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'darlehen_verzicht' THEN (SELECT b.fonds_id FROM darlehen_verzicht w JOIN instrument i ON i.id = w.instrument_id JOIN beteiligung b ON b.id = i.beteiligung_id WHERE w.id = datensatz)
    WHEN 'forderung' THEN (SELECT b.fonds_id FROM forderung x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'darlehen_kondition' THEN (SELECT b.fonds_id FROM darlehen_kondition x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'jahresueberschuss' THEN (SELECT b.fonds_id FROM jahresueberschuss x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'bewertung' THEN (SELECT b.fonds_id FROM bewertung x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'verkauf' THEN (SELECT b.fonds_id FROM verkauf x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'kaufpreisanpassung' THEN (SELECT b.fonds_id FROM kaufpreisanpassung x JOIN verkauf v ON v.id = x.verkauf_id JOIN beteiligung b ON b.id = v.beteiligung_id WHERE x.id = datensatz)
    WHEN 'wandlung' THEN (SELECT b.fonds_id FROM wandlung x JOIN beteiligung b ON b.id = x.darlehen_beteiligung_id WHERE x.id = datensatz)
    WHEN 'zinslauf' THEN (SELECT x.fonds_id FROM zinslauf x WHERE x.id = datensatz)
    WHEN 'bewertungsrunde' THEN (SELECT x.fonds_id FROM bewertungsrunde x WHERE x.id = datensatz)
    WHEN 'bericht' THEN (SELECT coalesce(x.fonds_id, (SELECT b.fonds_id FROM beteiligung b WHERE b.id = x.beteiligung_id)) FROM bericht x WHERE x.id = datensatz)
    WHEN 'deal' THEN (SELECT x.fonds_id FROM deal x WHERE x.id = datensatz)
    WHEN 'deal_phasenwechsel' THEN (SELECT d.fonds_id FROM deal_phasenwechsel x JOIN deal d ON d.id = x.deal_id WHERE x.id = datensatz)
    WHEN 'beschluss' THEN (SELECT d.fonds_id FROM beschluss x JOIN deal d ON d.id = x.deal_id WHERE x.id = datensatz)
    WHEN 'aktivitaet' THEN (SELECT d.fonds_id FROM aktivitaet x JOIN deal d ON d.id = x.deal_id WHERE x.id = datensatz)
    WHEN 'rundenposition' THEN (SELECT x.fonds_id FROM rundenposition x WHERE x.id = datensatz)
    WHEN 'beschlussvorlage' THEN (SELECT x.fonds_id FROM beschlussvorlage x WHERE x.id = datensatz)
    WHEN 'organisationsbeziehung' THEN (SELECT x.fonds_id FROM organisationsbeziehung x WHERE x.id = datensatz)
    WHEN 'fonds_kosten' THEN (SELECT x.fonds_id FROM fonds_kosten x WHERE x.id = datensatz)
    WHEN 'gremienmandat' THEN (SELECT b.fonds_id FROM gremienmandat x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'kapitalbuchung_entwurf' THEN (SELECT x.fonds_id FROM kapitalbuchung_entwurf x WHERE x.id = datensatz)
    WHEN 'fonds_mitteilung' THEN (SELECT x.fonds_id FROM fonds_mitteilung x WHERE x.id = datensatz)
    ELSE NULL
  END
$$;
