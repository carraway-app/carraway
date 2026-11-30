CREATE TABLE "mandant_mail_rechtliches" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"impressum_url" text,
	"datenschutz_url" text,
	"zeile" text,
	CONSTRAINT "mandant_mail_rechtliches_installation" CHECK ("mandant_mail_rechtliches"."id" = 1),
	CONSTRAINT "mandant_mail_rechtliches_impressum" CHECK ("mandant_mail_rechtliches"."impressum_url" IS NULL OR "mandant_mail_rechtliches"."impressum_url" LIKE 'https://%'),
	CONSTRAINT "mandant_mail_rechtliches_datenschutz" CHECK ("mandant_mail_rechtliches"."datenschutz_url" IS NULL OR "mandant_mail_rechtliches"."datenschutz_url" LIKE 'https://%')
);
