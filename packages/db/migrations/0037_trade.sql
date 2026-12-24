ALTER TYPE "public"."payment_mode" ADD VALUE 'on_account';--> statement-breakpoint
CREATE TABLE "bulk_quote_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" uuid NOT NULL,
	"sku_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_paise" integer,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "bulk_quote_items_qty" CHECK ("bulk_quote_items"."quantity" between 1 and 10000),
	CONSTRAINT "bulk_quote_items_price" CHECK ("bulk_quote_items"."unit_price_paise" is null or "bulk_quote_items"."unit_price_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bulk_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_no" text NOT NULL,
	"user_id" uuid NOT NULL,
	"institution_name" text NOT NULL,
	"gstin" text,
	"contact_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"location_id" uuid,
	"needed_by" date,
	"message" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"valid_until" date,
	"admin_note" text DEFAULT '' NOT NULL,
	"on_account" boolean DEFAULT false NOT NULL,
	"quoted_by" uuid,
	"quoted_at" timestamp with time zone,
	"order_id" uuid,
	"accepted_at" timestamp with time zone,
	"due_on" date,
	"paid_paise" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bulk_quotes_quote_no_unique" UNIQUE("quote_no"),
	CONSTRAINT "bulk_quotes_status" CHECK ("bulk_quotes"."status" in ('requested', 'quoted', 'accepted', 'declined', 'expired', 'cancelled')),
	CONSTRAINT "bulk_quotes_paid" CHECK ("bulk_quotes"."paid_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "institution_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"gstin" text,
	"billing_address" text,
	"credit_limit_paise" integer DEFAULT 0 NOT NULL,
	"credit_days" smallint DEFAULT 30 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "institution_accounts_limit" CHECK ("institution_accounts"."credit_limit_paise" >= 0),
	CONSTRAINT "institution_accounts_days" CHECK ("institution_accounts"."credit_days" between 0 and 180)
);
--> statement-breakpoint
CREATE TABLE "product_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"order_item_id" uuid,
	"rating" smallint NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"author_name" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"moderated_by" uuid,
	"moderated_at" timestamp with time zone,
	"reject_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_reviews_rating" CHECK ("product_reviews"."rating" between 1 and 5),
	CONSTRAINT "product_reviews_status" CHECK ("product_reviews"."status" in ('pending', 'approved', 'rejected')),
	CONSTRAINT "product_reviews_title" CHECK (length("product_reviews"."title") <= 120),
	CONSTRAINT "product_reviews_body" CHECK (length("product_reviews"."body") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "purchase_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_id" uuid NOT NULL,
	"sku_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"received_qty" integer DEFAULT 0 NOT NULL,
	"unit_cost_paise" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "purchase_order_items_qty" CHECK ("purchase_order_items"."quantity" between 1 and 100000),
	CONSTRAINT "purchase_order_items_received" CHECK ("purchase_order_items"."received_qty" >= 0),
	CONSTRAINT "purchase_order_items_cost" CHECK ("purchase_order_items"."unit_cost_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_no" text NOT NULL,
	"location_id" uuid NOT NULL,
	"brand_id" uuid,
	"supplier_name" text NOT NULL,
	"supplier_email" text,
	"supplier_phone" text,
	"supplier_gstin" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"expected_on" date,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"first_received_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_po_no_unique" UNIQUE("po_no"),
	CONSTRAINT "purchase_orders_status" CHECK ("purchase_orders"."status" in ('draft', 'sent', 'partly_received', 'received', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "stock_write_offs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"sku_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"reason" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"unit_cost_paise" integer,
	"requested_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_write_offs_qty" CHECK ("stock_write_offs"."quantity" between 1 and 100000),
	CONSTRAINT "stock_write_offs_reason" CHECK ("stock_write_offs"."reason" in ('damaged', 'lost', 'expired', 'obsolete', 'other')),
	CONSTRAINT "stock_write_offs_status" CHECK ("stock_write_offs"."status" in ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "wishlist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"student_profile_id" uuid,
	"product_id" uuid NOT NULL,
	"nudged_campaign_id" uuid,
	"nudged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wishlist_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"student_profile_id" uuid,
	"code" text NOT NULL,
	"opens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_shares_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "rating_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "rating_sum" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_receipts" ADD COLUMN "po_id" uuid;--> statement-breakpoint
ALTER TABLE "bulk_quote_items" ADD CONSTRAINT "bulk_quote_items_quote_id_bulk_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."bulk_quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_quote_items" ADD CONSTRAINT "bulk_quote_items_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_quotes" ADD CONSTRAINT "bulk_quotes_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_quotes" ADD CONSTRAINT "bulk_quotes_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_quotes" ADD CONSTRAINT "bulk_quotes_quoted_by_profiles_id_fk" FOREIGN KEY ("quoted_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_quotes" ADD CONSTRAINT "bulk_quotes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institution_accounts" ADD CONSTRAINT "institution_accounts_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_moderated_by_profiles_id_fk" FOREIGN KEY ("moderated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_sent_by_profiles_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_write_offs" ADD CONSTRAINT "stock_write_offs_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_write_offs" ADD CONSTRAINT "stock_write_offs_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_write_offs" ADD CONSTRAINT "stock_write_offs_requested_by_profiles_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_write_offs" ADD CONSTRAINT "stock_write_offs_decided_by_profiles_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_student_profile_id_student_profiles_id_fk" FOREIGN KEY ("student_profile_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_shares" ADD CONSTRAINT "wishlist_shares_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_shares" ADD CONSTRAINT "wishlist_shares_student_profile_id_student_profiles_id_fk" FOREIGN KEY ("student_profile_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bulk_quote_items_unique" ON "bulk_quote_items" USING btree ("quote_id","sku_id");--> statement-breakpoint
CREATE INDEX "bulk_quotes_user_idx" ON "bulk_quotes" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "bulk_quotes_status_idx" ON "bulk_quotes" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "product_reviews_unique" ON "product_reviews" USING btree ("product_id","user_id");--> statement-breakpoint
CREATE INDEX "product_reviews_product_idx" ON "product_reviews" USING btree ("product_id","status","created_at");--> statement-breakpoint
CREATE INDEX "product_reviews_status_idx" ON "product_reviews" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_items_unique" ON "purchase_order_items" USING btree ("po_id","sku_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_location_idx" ON "purchase_orders" USING btree ("location_id","status");--> statement-breakpoint
CREATE INDEX "purchase_orders_brand_idx" ON "purchase_orders" USING btree ("brand_id");--> statement-breakpoint
CREATE INDEX "stock_write_offs_location_idx" ON "stock_write_offs" USING btree ("location_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wishlist_items_unique" ON "wishlist_items" USING btree ("user_id","product_id",coalesce("student_profile_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX "wishlist_items_product_idx" ON "wishlist_items" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wishlist_shares_list" ON "wishlist_shares" USING btree ("user_id",coalesce("student_profile_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
-- Numbers for purchase orders and bulk quotes (D-178, D-180).
CREATE SEQUENCE IF NOT EXISTS public.purchase_order_no_seq START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS public.bulk_quote_no_seq START 1;--> statement-breakpoint
-- Purchase orders and write-offs (D-178, D-179): staff of the store and admins read; only the
-- server writes (audited services after role checks).
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY store_read ON public.purchase_orders FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.purchase_orders FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY po_read ON public.purchase_order_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.purchase_orders po WHERE po.id = po_id));--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.purchase_order_items FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.stock_write_offs ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY store_read ON public.stock_write_offs FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_write_offs FROM anon, authenticated;--> statement-breakpoint
-- Institution accounts and bulk quotes (D-180): the institution reads its own; admins read all.
ALTER TABLE public.institution_accounts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.institution_accounts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.institution_accounts FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.bulk_quotes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.bulk_quotes FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.bulk_quotes FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.bulk_quote_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY quote_read ON public.bulk_quote_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.bulk_quotes q WHERE q.id = quote_id));--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.bulk_quote_items FROM anon, authenticated;--> statement-breakpoint
-- Wishlists (D-181): the parent reads their own; writes and shared views go through the server.
ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.wishlist_items FOR SELECT TO authenticated
  USING (user_id = auth.uid());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.wishlist_items FROM anon, authenticated;--> statement-breakpoint
ALTER TABLE public.wishlist_shares ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.wishlist_shares FOR SELECT TO authenticated
  USING (user_id = auth.uid());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.wishlist_shares FROM anon, authenticated;--> statement-breakpoint
-- Reviews (D-182): anyone reads approved reviews; the author reads their own; admins all.
ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY public_read ON public.product_reviews FOR SELECT TO anon, authenticated
  USING (status = 'approved');--> statement-breakpoint
CREATE POLICY own_read ON public.product_reviews FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.product_reviews FROM anon, authenticated;
