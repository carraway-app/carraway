ALTER TYPE "public"."kapitalbuchung_art" ADD VALUE 'fonds_ausgleich';--> statement-breakpoint
ALTER TYPE "public"."kapitalbuchung_art" ADD VALUE 'fonds_ausgleich_storno';--> statement-breakpoint
CREATE TABLE "fonds_ausgleich" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fonds_id" uuid NOT NULL,
	"closing_id" uuid NOT NULL,
	"valuta" date NOT NULL,
	"zins_satz" numeric(9, 6),
	"zins_methode" text,
	"zins_ab" date,
	"zins_bis" date,
	"zins_basis" text,
	"betrag" numeric(18, 2) NOT NULL,
	"rechenweg" jsonb,
	"bemerkung" text,
	"storniert_ausgleich_id" uuid,
	"erfasst_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fonds_ausgleich_zins" CHECK (("fonds_ausgleich"."zins_satz" IS NULL) = ("fonds_ausgleich"."zins_methode" IS NULL) AND ("fonds_ausgleich"."zins_satz" IS NULL) = ("fonds_ausgleich"."zins_bis" IS NULL) AND ("fonds_ausgleich"."zins_satz" IS NULL) = ("fonds_ausgleich"."zins_basis" IS NULL) AND ("fonds_ausgleich"."zins_satz" IS NOT NULL OR "fonds_ausgleich"."zins_ab" IS NULL)),
	CONSTRAINT "fonds_ausgleich_zins_werte" CHECK (("fonds_ausgleich"."zins_satz" IS NULL OR ("fonds_ausgleich"."zins_satz" > 0 AND "fonds_ausgleich"."zins_satz" < 1)) AND ("fonds_ausgleich"."zins_methode" IS NULL OR "fonds_ausgleich"."zins_methode" IN ('30E/360', 'act/360', 'act/365', 'act/act')) AND ("fonds_ausgleich"."zins_basis" IS NULL OR "fonds_ausgleich"."zins_basis" IN ('abrufe', 'abrufe_und_kosten'))),
	CONSTRAINT "fonds_ausgleich_vorzeichen" CHECK (("fonds_ausgleich"."storniert_ausgleich_id" IS NULL AND "fonds_ausgleich"."betrag" >= 0) OR ("fonds_ausgleich"."storniert_ausgleich_id" IS NOT NULL AND "fonds_ausgleich"."betrag" <= 0))
);
--> statement-breakpoint
CREATE TABLE "fonds_ausgleich_anteil" (
	"ausgleich_id" uuid NOT NULL,
	"posten_art" text NOT NULL,
	"posten_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"betrag" numeric(18, 2) NOT NULL,
	"zins" numeric(18, 2) NOT NULL,
	"erfasst_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fonds_ausgleich_anteil_ausgleich_id_posten_id_organisation_id_pk" PRIMARY KEY("ausgleich_id","posten_id","organisation_id"),
	CONSTRAINT "fonds_ausgleich_anteil_art" CHECK ("fonds_ausgleich_anteil"."posten_art" IN ('abruf', 'kosten'))
);
--> statement-breakpoint
CREATE TABLE "fonds_ausgleich_mitteilung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ausgleich_id" uuid NOT NULL,
	"fonds_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"valuta" date NOT NULL,
	"betrag" numeric(18, 2) NOT NULL,
	"sprache" text NOT NULL,
	"datei_name" text NOT NULL,
	"datei_schluessel" text NOT NULL,
	"datei_sha256" text NOT NULL,
	"datei_groesse" integer NOT NULL,
	"freigegeben_von" text NOT NULL,
	"freigegeben_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fonds_ausgleich_mitteilung_sprache" CHECK ("fonds_ausgleich_mitteilung"."sprache" IN ('de', 'en'))
);
--> statement-breakpoint
ALTER TABLE "fonds_ausgleich" ADD CONSTRAINT "fonds_ausgleich_fonds_id_fonds_id_fk" FOREIGN KEY ("fonds_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich" ADD CONSTRAINT "fonds_ausgleich_closing_id_fonds_closing_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."fonds_closing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich" ADD CONSTRAINT "fonds_ausgleich_storniert_ausgleich_id_fonds_ausgleich_id_fk" FOREIGN KEY ("storniert_ausgleich_id") REFERENCES "public"."fonds_ausgleich"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich_anteil" ADD CONSTRAINT "fonds_ausgleich_anteil_ausgleich_id_fonds_ausgleich_id_fk" FOREIGN KEY ("ausgleich_id") REFERENCES "public"."fonds_ausgleich"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich_anteil" ADD CONSTRAINT "fonds_ausgleich_anteil_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich_mitteilung" ADD CONSTRAINT "fonds_ausgleich_mitteilung_ausgleich_id_fonds_ausgleich_id_fk" FOREIGN KEY ("ausgleich_id") REFERENCES "public"."fonds_ausgleich"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich_mitteilung" ADD CONSTRAINT "fonds_ausgleich_mitteilung_fonds_id_fonds_id_fk" FOREIGN KEY ("fonds_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fonds_ausgleich_mitteilung" ADD CONSTRAINT "fonds_ausgleich_mitteilung_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fonds_ausgleich_fonds_valuta_idx" ON "fonds_ausgleich" USING btree ("fonds_id","valuta");--> statement-breakpoint
CREATE INDEX "fonds_ausgleich_closing_idx" ON "fonds_ausgleich" USING btree ("closing_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fonds_ausgleich_storno_uq" ON "fonds_ausgleich" USING btree ("storniert_ausgleich_id");--> statement-breakpoint
CREATE INDEX "fonds_ausgleich_anteil_posten_idx" ON "fonds_ausgleich_anteil" USING btree ("posten_id");--> statement-breakpoint
CREATE INDEX "fonds_ausgleich_anteil_organisation_idx" ON "fonds_ausgleich_anteil" USING btree ("organisation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fonds_ausgleich_mitteilung_ausgleich_organisation_uq" ON "fonds_ausgleich_mitteilung" USING btree ("ausgleich_id","organisation_id");--> statement-breakpoint
CREATE INDEX "fonds_ausgleich_mitteilung_organisation_idx" ON "fonds_ausgleich_mitteilung" USING btree ("organisation_id","valuta");--> statement-breakpoint
-- Ausgleiche, ihre Anteile und Mitteilungen sind unveränderlich wie Kostenbuchungen; Korrektur nur per Storno. TRUNCATE bleibt erlaubt.
CREATE TRIGGER fonds_ausgleich_unveraenderlich BEFORE UPDATE OR DELETE ON fonds_ausgleich
  FOR EACH ROW EXECUTE FUNCTION lp_buchung_unveraenderlich();--> statement-breakpoint
CREATE TRIGGER fonds_ausgleich_anteil_unveraenderlich BEFORE UPDATE OR DELETE ON fonds_ausgleich_anteil
  FOR EACH ROW EXECUTE FUNCTION lp_buchung_unveraenderlich();--> statement-breakpoint
CREATE TRIGGER fonds_ausgleich_mitteilung_unveraenderlich BEFORE UPDATE OR DELETE ON fonds_ausgleich_mitteilung
  FOR EACH ROW EXECUTE FUNCTION lp_buchung_unveraenderlich();--> statement-breakpoint
-- Ein Storno gleicht einen Ausgleich desselben Fonds und Closings aus, der selbst kein Storno ist, mit Valuta nicht davor.
CREATE FUNCTION fonds_ausgleich_storno_pruefen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM fonds_ausgleich a WHERE a.id = NEW.storniert_ausgleich_id AND a.storniert_ausgleich_id IS NULL
      AND a.fonds_id = NEW.fonds_id AND a.closing_id = NEW.closing_id AND a.betrag = -NEW.betrag AND a.valuta <= NEW.valuta
  ) THEN
    RAISE EXCEPTION 'Das Storno muss den ursprünglichen Ausgleich desselben Fonds und Closings ausgleichen' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER fonds_ausgleich_storno_pruefen BEFORE INSERT ON fonds_ausgleich
  FOR EACH ROW WHEN (NEW.storniert_ausgleich_id IS NOT NULL) EXECUTE FUNCTION fonds_ausgleich_storno_pruefen();--> statement-breakpoint
-- Periodensperre wie bei Fondsbewegungen und Kostenbuchungen.
CREATE TRIGGER fonds_ausgleich_periodensperre BEFORE INSERT ON fonds_ausgleich
  FOR EACH ROW EXECUTE FUNCTION periodensperre_fonds_bewegung();--> statement-breakpoint
-- Je Posten ergeben die Differenzen und der Zins eines Ausgleichs zum Ende der Transaktion genau null.
CREATE FUNCTION fonds_ausgleich_anteile_pruefen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  differenz numeric;
  zins numeric;
BEGIN
  SELECT coalesce(sum(a.betrag), 0), coalesce(sum(a.zins), 0) INTO differenz, zins
    FROM fonds_ausgleich_anteil a WHERE a.ausgleich_id = NEW.ausgleich_id AND a.posten_id = NEW.posten_id;
  IF differenz <> 0 OR zins <> 0 THEN
    RAISE EXCEPTION 'Die Anteile des Ausgleichs ergeben je Posten nicht null (Differenz %, Zins %)', differenz, zins USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER fonds_ausgleich_anteile_summe AFTER INSERT ON fonds_ausgleich_anteil
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fonds_ausgleich_anteile_pruefen();--> statement-breakpoint
-- Das Änderungsprotokoll ordnet Ausgleiche und ihre Mitteilungen dem Fonds zu (Fassung aus 0136 plus zwei Tabellen).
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
    WHEN 'lp_zahlung' THEN (SELECT b.fonds_id FROM lp_zahlung z JOIN fonds_bewegung b ON b.id = z.bewegung_id WHERE z.id = datensatz)
    WHEN 'fonds_mitteilung' THEN (SELECT x.fonds_id FROM fonds_mitteilung x WHERE x.id = datensatz)
    WHEN 'fonds_ausgleich' THEN (SELECT x.fonds_id FROM fonds_ausgleich x WHERE x.id = datensatz)
    WHEN 'fonds_ausgleich_mitteilung' THEN (SELECT x.fonds_id FROM fonds_ausgleich_mitteilung x WHERE x.id = datensatz)
    ELSE NULL
  END
$$;