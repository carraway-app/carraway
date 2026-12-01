CREATE TABLE "kurs_import_einstellung" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"aktiv" boolean DEFAULT false NOT NULL,
	"letzter_lauf_am" timestamp with time zone,
	"letztes_ergebnis" text,
	"letzter_fehler" text,
	"letzte_neue" integer,
	"letzte_abweichende" integer,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kurs_import_einstellung_eine_zeile" CHECK ("kurs_import_einstellung"."id" = 1),
	CONSTRAINT "kurs_import_einstellung_ergebnis" CHECK ("kurs_import_einstellung"."letztes_ergebnis" IS NULL OR "kurs_import_einstellung"."letztes_ergebnis" IN ('ok', 'error'))
);
