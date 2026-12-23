CREATE TABLE "till_closes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"expected_cash_paise" integer NOT NULL,
	"expected_cod_paise" integer NOT NULL,
	"expected_upi_paise" integer NOT NULL,
	"counted_cash_paise" integer NOT NULL,
	"counted_upi_paise" integer NOT NULL,
	"cash_diff_paise" integer NOT NULL,
	"upi_diff_paise" integer NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"closed_by" uuid,
	"closed_at" timestamp with time zone NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "till_closes_status" CHECK ("till_closes"."status" in ('balanced', 'short', 'over')),
	CONSTRAINT "till_closes_counted" CHECK ("till_closes"."counted_cash_paise" >= 0 and "till_closes"."counted_upi_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "till_closes" ADD CONSTRAINT "till_closes_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "till_closes" ADD CONSTRAINT "till_closes_closed_by_profiles_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "till_closes" ADD CONSTRAINT "till_closes_reviewed_by_profiles_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "till_closes_day_uq" ON "till_closes" USING btree ("location_id","business_date");--> statement-breakpoint
CREATE INDEX "till_closes_date_idx" ON "till_closes" USING btree ("business_date");--> statement-breakpoint
-- Till close (D-162): staff of the store and admins read; only the server writes.
ALTER TABLE public.till_closes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY store_read ON public.till_closes FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.till_closes FROM anon, authenticated;
