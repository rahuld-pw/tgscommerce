CREATE TABLE "hero_slides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"badge" text,
	"cta_label" text,
	"link" text DEFAULT '/' NOT NULL,
	"image_key" text,
	"theme" text DEFAULT 'brand' NOT NULL,
	"offer_campaign_id" uuid,
	"product_id" uuid,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hero_slides_theme" CHECK ("hero_slides"."theme" in ('brand', 'accent', 'sky', 'emerald', 'rose', 'ink')),
	CONSTRAINT "hero_slides_link" CHECK ("hero_slides"."link" like '/%' and "hero_slides"."link" not like '//%'),
	CONSTRAINT "hero_slides_window" CHECK ("hero_slides"."ends_at" is null or "hero_slides"."starts_at" is null or "hero_slides"."ends_at" > "hero_slides"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "marketing_popups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"image_key" text,
	"cta_label" text,
	"link" text,
	"coupon_code" text,
	"product_id" uuid,
	"theme" text DEFAULT 'brand' NOT NULL,
	"trigger" text DEFAULT 'delay' NOT NULL,
	"delay_seconds" integer DEFAULT 4 NOT NULL,
	"frequency" text DEFAULT 'daily' NOT NULL,
	"audience" text DEFAULT 'all' NOT NULL,
	"pages" text DEFAULT 'home' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_popups_theme" CHECK ("marketing_popups"."theme" in ('brand', 'accent', 'sky', 'emerald', 'rose', 'ink')),
	CONSTRAINT "marketing_popups_trigger" CHECK ("marketing_popups"."trigger" in ('load', 'delay', 'scroll', 'exit')),
	CONSTRAINT "marketing_popups_frequency" CHECK ("marketing_popups"."frequency" in ('once', 'daily', 'session', 'always')),
	CONSTRAINT "marketing_popups_audience" CHECK ("marketing_popups"."audience" in ('all', 'guests', 'customers')),
	CONSTRAINT "marketing_popups_pages" CHECK ("marketing_popups"."pages" in ('home', 'shop', 'all')),
	CONSTRAINT "marketing_popups_delay" CHECK ("marketing_popups"."delay_seconds" between 0 and 120),
	CONSTRAINT "marketing_popups_link" CHECK ("marketing_popups"."link" is null or ("marketing_popups"."link" like '/%' and "marketing_popups"."link" not like '//%')),
	CONSTRAINT "marketing_popups_window" CHECK ("marketing_popups"."ends_at" is null or "marketing_popups"."starts_at" is null or "marketing_popups"."ends_at" > "marketing_popups"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "sponsored_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"sponsor" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sponsored_products_window" CHECK ("sponsored_products"."ends_at" is null or "sponsored_products"."starts_at" is null or "sponsored_products"."ends_at" > "sponsored_products"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "hero_slides" ADD CONSTRAINT "hero_slides_offer_campaign_id_offer_campaigns_id_fk" FOREIGN KEY ("offer_campaign_id") REFERENCES "public"."offer_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hero_slides" ADD CONSTRAINT "hero_slides_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hero_slides" ADD CONSTRAINT "hero_slides_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_popups" ADD CONSTRAINT "marketing_popups_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_popups" ADD CONSTRAINT "marketing_popups_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsored_products" ADD CONSTRAINT "sponsored_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsored_products" ADD CONSTRAINT "sponsored_products_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hero_slides_sort_idx" ON "hero_slides" USING btree ("active","sort");--> statement-breakpoint
CREATE INDEX "marketing_popups_active_idx" ON "marketing_popups" USING btree ("active","priority");--> statement-breakpoint
CREATE INDEX "sponsored_products_sort_idx" ON "sponsored_products" USING btree ("active","sort");--> statement-breakpoint
-- Marketing content: anyone may read active rows (the app also checks the time window);
-- central admins manage it. Writes go through audited admin services (D-108).
ALTER TABLE public.hero_slides ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.sponsored_products ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.marketing_popups ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.hero_slides FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY admin_all ON public.sponsored_products FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY admin_all ON public.marketing_popups FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.hero_slides FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.sponsored_products FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.marketing_popups FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
REVOKE TRUNCATE ON public.hero_slides, public.sponsored_products, public.marketing_popups FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.hero_slides, public.sponsored_products, public.marketing_popups FROM anon;
