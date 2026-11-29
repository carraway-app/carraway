-- KI-Modul „Agenten und Entwürfe“: Investmentkriterien, Entwürfe zu Deals, Gremienvorschläge und -beschlüsse, Regeln und Befunde der Frühwarnung, nächtlicher Lauf mit Morgenliste.
CREATE TABLE "board_proposal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"investment_id" uuid NOT NULL,
	"fund_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"assignee" text,
	"due_date" date,
	"body" text,
	"meeting_date" date,
	"page" integer NOT NULL,
	"quote" text NOT NULL,
	"quote_hash" text NOT NULL,
	"source" text DEFAULT 'text' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"result_type" text,
	"result_id" uuid,
	"provider" text,
	"model" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_proposal_kind" CHECK ("board_proposal"."kind" IN ('resolution', 'task')),
	CONSTRAINT "board_proposal_status" CHECK ("board_proposal"."status" IN ('open', 'accepted', 'discarded'))
);
--> statement-breakpoint
CREATE TABLE "board_resolution" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"investment_id" uuid NOT NULL,
	"body" text NOT NULL,
	"date" date NOT NULL,
	"text" text NOT NULL,
	"document_id" uuid,
	"page" integer,
	"quote" text,
	"proposal_id" uuid,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deal_draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"fund_id" uuid,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"sections" jsonb NOT NULL,
	"calculations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"inputs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"edited" boolean DEFAULT false NOT NULL,
	"provider" text,
	"model" text,
	"region" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_by" text,
	"changed_at" timestamp with time zone,
	"released_by" text,
	"released_at" timestamp with time zone,
	CONSTRAINT "deal_draft_kind" CHECK ("deal_draft"."kind" IN ('memo', 'committee_paper')),
	CONSTRAINT "deal_draft_status" CHECK ("deal_draft"."status" IN ('draft', 'released')),
	CONSTRAINT "deal_draft_released" CHECK (("deal_draft"."status" = 'released') = ("deal_draft"."released_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "early_warning_finding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"investment_id" uuid NOT NULL,
	"fund_id" uuid NOT NULL,
	"category" text NOT NULL,
	"kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"rule_id" uuid,
	"trigger" jsonb NOT NULL,
	"trigger_at" date NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"acknowledged_by" uuid,
	"acknowledged_at" timestamp with time zone,
	"note" text,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "early_warning_finding_category" CHECK ("early_warning_finding"."category" IN ('warning', 'valuation_trigger')),
	CONSTRAINT "early_warning_finding_status" CHECK ("early_warning_finding"."status" IN ('open', 'acknowledged', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "early_warning_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fund_id" uuid NOT NULL,
	"investment_id" uuid,
	"kind" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"metric_key" text,
	"direction" text,
	"threshold" numeric(24, 6),
	"tolerance_days" integer,
	"label" text,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "early_warning_rule_kind" CHECK ("early_warning_rule"."kind" IN ('runway', 'missing_report', 'covenant', 'milestone', 'register_event', 'new_round', 'down_round', 'insolvency')),
	CONSTRAINT "early_warning_rule_direction" CHECK ("early_warning_rule"."direction" IS NULL OR "early_warning_rule"."direction" IN ('min', 'max')),
	CONSTRAINT "early_warning_rule_covenant" CHECK ("early_warning_rule"."kind" <> 'covenant' OR ("early_warning_rule"."investment_id" IS NOT NULL AND "early_warning_rule"."metric_key" IS NOT NULL AND "early_warning_rule"."direction" IS NOT NULL AND "early_warning_rule"."threshold" IS NOT NULL)),
	CONSTRAINT "early_warning_rule_runway" CHECK ("early_warning_rule"."kind" <> 'runway' OR "early_warning_rule"."active" = false OR "early_warning_rule"."threshold" IS NOT NULL),
	CONSTRAINT "early_warning_rule_days" CHECK ("early_warning_rule"."tolerance_days" IS NULL OR "early_warning_rule"."tolerance_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fund_criteria" (
	"fund_id" uuid PRIMARY KEY NOT NULL,
	"focus" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ticket_min" numeric(18, 2),
	"ticket_max" numeric(18, 2),
	"regions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"funding_program_id" uuid,
	"funding_max_age_years" integer,
	"funding_max_employees" integer,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fund_criteria_ticket" CHECK (("fund_criteria"."ticket_min" IS NULL OR "fund_criteria"."ticket_min" >= 0) AND ("fund_criteria"."ticket_max" IS NULL OR "fund_criteria"."ticket_max" >= 0) AND ("fund_criteria"."ticket_min" IS NULL OR "fund_criteria"."ticket_max" IS NULL OR "fund_criteria"."ticket_max" >= "fund_criteria"."ticket_min")),
	CONSTRAINT "fund_criteria_funding" CHECK (("fund_criteria"."funding_max_age_years" IS NULL OR "fund_criteria"."funding_max_age_years" >= 0) AND ("fund_criteria"."funding_max_employees" IS NULL OR "fund_criteria"."funding_max_employees" >= 0))
);
--> statement-breakpoint
CREATE TABLE "morning_list_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"code" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"fund_id" uuid,
	"area" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"path" text NOT NULL,
	"due_on" date,
	"severity" text DEFAULT 'info' NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "morning_list_entry_kind" CHECK ("morning_list_entry"."kind" IN ('data_quality', 'approval', 'deadline', 'register_event', 'early_warning')),
	CONSTRAINT "morning_list_entry_severity" CHECK ("morning_list_entry"."severity" IN ('info', 'warning'))
);
--> statement-breakpoint
CREATE TABLE "nightly_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day" date NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	CONSTRAINT "nightly_run_status" CHECK ("nightly_run"."status" IN ('running', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "board_proposal" ADD CONSTRAINT "board_proposal_investment_id_beteiligung_id_fk" FOREIGN KEY ("investment_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_proposal" ADD CONSTRAINT "board_proposal_fund_id_fonds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_proposal" ADD CONSTRAINT "board_proposal_document_id_dokument_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."dokument"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_proposal" ADD CONSTRAINT "board_proposal_decided_by_benutzer_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_resolution" ADD CONSTRAINT "board_resolution_investment_id_beteiligung_id_fk" FOREIGN KEY ("investment_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_resolution" ADD CONSTRAINT "board_resolution_document_id_dokument_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."dokument"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_draft" ADD CONSTRAINT "deal_draft_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_draft" ADD CONSTRAINT "deal_draft_fund_id_fonds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "early_warning_finding" ADD CONSTRAINT "early_warning_finding_investment_id_beteiligung_id_fk" FOREIGN KEY ("investment_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "early_warning_finding" ADD CONSTRAINT "early_warning_finding_fund_id_fonds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "early_warning_finding" ADD CONSTRAINT "early_warning_finding_rule_id_early_warning_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."early_warning_rule"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "early_warning_finding" ADD CONSTRAINT "early_warning_finding_acknowledged_by_benutzer_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "early_warning_rule" ADD CONSTRAINT "early_warning_rule_fund_id_fonds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "early_warning_rule" ADD CONSTRAINT "early_warning_rule_investment_id_beteiligung_id_fk" FOREIGN KEY ("investment_id") REFERENCES "public"."beteiligung"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_criteria" ADD CONSTRAINT "fund_criteria_fund_id_fonds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_criteria" ADD CONSTRAINT "fund_criteria_funding_program_id_foerderprogramm_id_fk" FOREIGN KEY ("funding_program_id") REFERENCES "public"."foerderprogramm"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "morning_list_entry" ADD CONSTRAINT "morning_list_entry_fund_id_fonds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."fonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "board_proposal_quote_uq" ON "board_proposal" USING btree ("document_id","investment_id","kind","quote_hash");--> statement-breakpoint
CREATE INDEX "board_proposal_investment_idx" ON "board_proposal" USING btree ("investment_id","status");--> statement-breakpoint
CREATE INDEX "board_resolution_investment_idx" ON "board_resolution" USING btree ("investment_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "board_resolution_proposal_uq" ON "board_resolution" USING btree ("proposal_id") WHERE "board_resolution"."proposal_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "deal_draft_open_uq" ON "deal_draft" USING btree ("deal_id","kind") WHERE "deal_draft"."status" = 'draft';--> statement-breakpoint
CREATE INDEX "deal_draft_deal_idx" ON "deal_draft" USING btree ("deal_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "early_warning_finding_uq" ON "early_warning_finding" USING btree ("investment_id","kind","dedupe_key");--> statement-breakpoint
CREATE INDEX "early_warning_finding_fund_idx" ON "early_warning_finding" USING btree ("fund_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "early_warning_rule_uq" ON "early_warning_rule" USING btree ("fund_id",coalesce("investment_id", '00000000-0000-0000-0000-000000000000'::uuid),"kind",coalesce("metric_key", ''));--> statement-breakpoint
CREATE UNIQUE INDEX "morning_list_entry_uq" ON "morning_list_entry" USING btree ("day","kind","dedupe_key");--> statement-breakpoint
CREATE INDEX "morning_list_entry_day_idx" ON "morning_list_entry" USING btree ("day","fund_id");--> statement-breakpoint
CREATE UNIQUE INDEX "nightly_run_day_uq" ON "nightly_run" USING btree ("day");