CREATE TABLE "queue_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"token_no" integer NOT NULL,
	"shipment_id" uuid,
	"user_id" uuid,
	"name" text,
	"source" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"counter" text,
	"called_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "queue_tokens_status" CHECK ("queue_tokens"."status" in ('waiting', 'called', 'served', 'skipped')),
	CONSTRAINT "queue_tokens_source" CHECK ("queue_tokens"."source" in ('customer', 'desk'))
);
--> statement-breakpoint
ALTER TABLE "queue_tokens" ADD CONSTRAINT "queue_tokens_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_tokens" ADD CONSTRAINT "queue_tokens_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_tokens" ADD CONSTRAINT "queue_tokens_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_tokens" ADD CONSTRAINT "queue_tokens_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "queue_tokens_no_uq" ON "queue_tokens" USING btree ("location_id","business_date","token_no");--> statement-breakpoint
CREATE INDEX "queue_tokens_shipment_idx" ON "queue_tokens" USING btree ("shipment_id");--> statement-breakpoint
CREATE INDEX "queue_tokens_user_idx" ON "queue_tokens" USING btree ("user_id");--> statement-breakpoint
-- Queue tokens (D-164): store staff and admins read their store's queue, customers their own
-- tokens; only the server writes.
ALTER TABLE public.queue_tokens ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY store_read ON public.queue_tokens FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
CREATE POLICY own_read ON public.queue_tokens FOR SELECT TO authenticated
  USING (user_id = auth.uid());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.queue_tokens FROM anon, authenticated;
