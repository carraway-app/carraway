CREATE TABLE "unternehmen_sitzung" (
	"token_hash" text NOT NULL,
	"zugang_id" uuid NOT NULL,
	"ablauf" timestamp with time zone NOT NULL,
	CONSTRAINT "unternehmen_sitzung_token_hash_zugang_id_pk" PRIMARY KEY("token_hash","zugang_id")
);
--> statement-breakpoint
CREATE TABLE "unternehmen_zugang" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"beteiligung_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"email" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unternehmen_sitzung" ADD CONSTRAINT "unternehmen_sitzung_zugang_id_unternehmen_zugang_id_fk" FOREIGN KEY ("zugang_id") REFERENCES "public"."unternehmen_zugang"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unternehmen_zugang" ADD CONSTRAINT "unternehmen_zugang_beteiligung_id_beteiligung_id_fk" FOREIGN KEY ("beteiligung_id") REFERENCES "public"."beteiligung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unternehmen_zugang" ADD CONSTRAINT "unternehmen_zugang_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unternehmen_zugang" ADD CONSTRAINT "unternehmen_zugang_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unternehmen_sitzung_zugang_idx" ON "unternehmen_sitzung" USING btree ("zugang_id");--> statement-breakpoint
CREATE INDEX "unternehmen_sitzung_ablauf_idx" ON "unternehmen_sitzung" USING btree ("ablauf");--> statement-breakpoint
CREATE UNIQUE INDEX "unternehmen_zugang_beteiligung_person_uq" ON "unternehmen_zugang" USING btree ("beteiligung_id","person_id");--> statement-breakpoint
CREATE INDEX "unternehmen_zugang_email_idx" ON "unternehmen_zugang" USING btree ("email");--> statement-breakpoint
CREATE INDEX "unternehmen_zugang_person_idx" ON "unternehmen_zugang" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "unternehmen_zugang_organisation_idx" ON "unternehmen_zugang" USING btree ("organisation_id");