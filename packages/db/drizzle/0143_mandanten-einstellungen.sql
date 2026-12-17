CREATE TABLE "mandant_ki" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"anbieter" text NOT NULL,
	"region" text NOT NULL,
	"modell" text NOT NULL,
	"schluessel_verschluesselt" text NOT NULL,
	CONSTRAINT "mandant_ki_installation" CHECK ("mandant_ki"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "mandant_marke" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"akzent" text,
	"logo" text,
	CONSTRAINT "mandant_marke_installation" CHECK ("mandant_marke"."id" = 1),
	CONSTRAINT "mandant_marke_akzent" CHECK ("mandant_marke"."akzent" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "mandant_marke_logo" CHECK (length("mandant_marke"."logo") <= 699052)
);
