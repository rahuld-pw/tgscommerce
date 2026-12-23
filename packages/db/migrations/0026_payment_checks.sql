CREATE TABLE "payment_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_date" date NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"provider" text,
	"provider_checked" boolean DEFAULT false NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"issue_count" integer DEFAULT 0 NOT NULL,
	"error" text,
	"triggered_by" uuid,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_checks_status" CHECK ("payment_checks"."status" in ('running', 'ok', 'issues', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "payment_checks" ADD CONSTRAINT "payment_checks_triggered_by_profiles_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_checks_date_idx" ON "payment_checks" USING btree ("check_date");--> statement-breakpoint
-- Daily payment check (D-161): admins read; only the server (job, admin action) writes.
ALTER TABLE public.payment_checks ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_read ON public.payment_checks FOR SELECT TO authenticated USING (app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payment_checks FROM anon, authenticated;
