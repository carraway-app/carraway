CREATE TABLE "mcp_oauth_client" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"redirect_uris" jsonb NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_genutzt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_code" (
	"hash" text PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"umfang" text NOT NULL,
	"resource" text NOT NULL,
	"ablauf" timestamp with time zone NOT NULL,
	"verbraucht_am" timestamp with time zone,
	"verbindung_id" uuid,
	CONSTRAINT "mcp_oauth_code_umfang" CHECK ("mcp_oauth_code"."umfang" IN ('lesen', 'schreiben'))
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"verbindung_id" uuid NOT NULL,
	"art" text NOT NULL,
	"hash" text NOT NULL,
	"ablauf" timestamp with time zone NOT NULL,
	"verbraucht_am" timestamp with time zone,
	CONSTRAINT "mcp_oauth_token_hash_unique" UNIQUE("hash"),
	CONSTRAINT "mcp_oauth_token_art" CHECK ("mcp_oauth_token"."art" IN ('zugriff', 'refresh'))
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_verbindung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"umfang" text NOT NULL,
	"resource" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_genutzt" timestamp with time zone,
	"widerrufen_am" timestamp with time zone,
	"widerrufen_von" uuid,
	"widerruf_grund" text,
	CONSTRAINT "mcp_oauth_verbindung_umfang" CHECK ("mcp_oauth_verbindung"."umfang" IN ('lesen', 'schreiben')),
	CONSTRAINT "mcp_oauth_verbindung_widerruf_grund" CHECK ("mcp_oauth_verbindung"."widerruf_grund" IS NULL OR "mcp_oauth_verbindung"."widerruf_grund" IN ('person', 'administrator', 'client', 'reuse', 'replaced', 'person_disabled', 'expired'))
);
--> statement-breakpoint
ALTER TABLE "mcp_oauth_code" ADD CONSTRAINT "mcp_oauth_code_client_id_mcp_oauth_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."mcp_oauth_client"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_code" ADD CONSTRAINT "mcp_oauth_code_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_code" ADD CONSTRAINT "mcp_oauth_code_verbindung_id_mcp_oauth_verbindung_id_fk" FOREIGN KEY ("verbindung_id") REFERENCES "public"."mcp_oauth_verbindung"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_token" ADD CONSTRAINT "mcp_oauth_token_verbindung_id_mcp_oauth_verbindung_id_fk" FOREIGN KEY ("verbindung_id") REFERENCES "public"."mcp_oauth_verbindung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_verbindung" ADD CONSTRAINT "mcp_oauth_verbindung_client_id_mcp_oauth_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."mcp_oauth_client"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_verbindung" ADD CONSTRAINT "mcp_oauth_verbindung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_oauth_token_verbindung_idx" ON "mcp_oauth_token" USING btree ("verbindung_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_verbindung_benutzer_idx" ON "mcp_oauth_verbindung" USING btree ("benutzer_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_verbindung_client_idx" ON "mcp_oauth_verbindung" USING btree ("client_id");