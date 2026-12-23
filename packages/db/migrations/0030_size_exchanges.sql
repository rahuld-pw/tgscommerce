CREATE TABLE "size_exchanges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exchange_no" text NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"user_id" uuid,
	"location_id" uuid NOT NULL,
	"from_sku_id" uuid NOT NULL,
	"to_sku_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"difference_paise" integer DEFAULT 0 NOT NULL,
	"hsn_code" text,
	"gst_rate_bp" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"source" text NOT NULL,
	"reason" text,
	"hold_until" timestamp with time zone,
	"condition" text,
	"collect_method" text,
	"collect_reference" text,
	"credit_id" uuid,
	"requested_by" uuid,
	"completed_by" uuid,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "size_exchanges_exchange_no_unique" UNIQUE("exchange_no"),
	CONSTRAINT "size_exchanges_qty" CHECK ("size_exchanges"."quantity" > 0),
	CONSTRAINT "size_exchanges_status" CHECK ("size_exchanges"."status" in ('requested', 'completed', 'cancelled', 'expired')),
	CONSTRAINT "size_exchanges_source" CHECK ("size_exchanges"."source" in ('customer', 'desk')),
	CONSTRAINT "size_exchanges_condition" CHECK ("size_exchanges"."condition" is null or "size_exchanges"."condition" in ('resellable', 'damaged')),
	CONSTRAINT "size_exchanges_method" CHECK ("size_exchanges"."collect_method" is null or "size_exchanges"."collect_method" in ('cash', 'upi'))
);
--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_from_sku_id_skus_id_fk" FOREIGN KEY ("from_sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_to_sku_id_skus_id_fk" FOREIGN KEY ("to_sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_credit_id_store_credits_id_fk" FOREIGN KEY ("credit_id") REFERENCES "public"."store_credits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_requested_by_profiles_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_exchanges" ADD CONSTRAINT "size_exchanges_completed_by_profiles_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "size_exchanges_order_idx" ON "size_exchanges" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "size_exchanges_item_idx" ON "size_exchanges" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "size_exchanges_location_idx" ON "size_exchanges" USING btree ("location_id","status");--> statement-breakpoint
CREATE INDEX "size_exchanges_user_idx" ON "size_exchanges" USING btree ("user_id");--> statement-breakpoint
-- Size exchanges (D-167): store staff and admins read their store's exchanges, customers their
-- own; only the server writes.
ALTER TABLE public.size_exchanges ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY store_read ON public.size_exchanges FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
CREATE POLICY own_read ON public.size_exchanges FOR SELECT TO authenticated
  USING (user_id = auth.uid());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.size_exchanges FROM anon, authenticated;
