CREATE TABLE "payment_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"shipment_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_cipher" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"provider" text,
	"provider_order_id" text,
	"payment_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "payment_links_provider_order_id_unique" UNIQUE("provider_order_id"),
	CONSTRAINT "payment_links_status" CHECK ("payment_links"."status" in ('open', 'paid', 'cancelled')),
	CONSTRAINT "payment_links_amount" CHECK ("payment_links"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_links_shipment_idx" ON "payment_links" USING btree ("shipment_id","status");--> statement-breakpoint
-- Payment links (D-156): admins only under RLS; shoppers and staff reach them through server
-- services (token lookup, staff permission checks) on the owner connection.
ALTER TABLE public.payment_links ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.payment_links FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
REVOKE TRUNCATE ON public.payment_links FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.payment_links FROM anon;
