ALTER TABLE "mcp_oauth_client" ADD COLUMN "metadaten_url" text;--> statement-breakpoint
ALTER TABLE "mcp_oauth_client" ADD COLUMN "metadaten_bis" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mcp_oauth_client" ADD CONSTRAINT "mcp_oauth_client_metadaten_url_unique" UNIQUE("metadaten_url");