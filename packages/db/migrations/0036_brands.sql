CREATE TABLE "brand_suppliers" (
	"brand_id" uuid PRIMARY KEY NOT NULL,
	"supplier_name" text,
	"contact_name" text,
	"phone" text,
	"email" text,
	"gstin" text,
	"address" text,
	"lead_time_days" smallint,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"logo_key" text,
	"website" text,
	"manufacturer_name" text,
	"manufacturer_address" text,
	"country_of_origin" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brands_slug_unique" UNIQUE("slug"),
	CONSTRAINT "brands_name" CHECK (length("brands"."name") between 1 and 120),
	CONSTRAINT "brands_website" CHECK ("brands"."website" is null or "brands"."website" ~ '^https?://')
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "brand_id" uuid;--> statement-breakpoint
ALTER TABLE "brand_suppliers" ADD CONSTRAINT "brand_suppliers_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "brands_name_lower_idx" ON "brands" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_brand_idx" ON "products" USING btree ("brand_id");--> statement-breakpoint
-- Brands (D-177): anyone may read active brands; admins manage them through audited services.
-- Supplier details are staff-only: only admins read and write them (audited services).
ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.brands FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.brands FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
REVOKE TRUNCATE ON public.brands FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.brands FROM anon;--> statement-breakpoint
ALTER TABLE public.brand_suppliers ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.brand_suppliers FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
REVOKE TRUNCATE ON public.brand_suppliers FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.brand_suppliers FROM anon;--> statement-breakpoint
-- Existing products: one brand per distinct brand text, linked by name.
INSERT INTO public.brands (name, slug)
SELECT DISTINCT ON (lower(trim(brand))) trim(brand),
       trim(both '-' from regexp_replace(lower(trim(brand)), '[^a-z0-9]+', '-', 'g'))
  FROM public.products
 WHERE brand IS NOT NULL AND trim(brand) <> ''
   AND trim(both '-' from regexp_replace(lower(trim(brand)), '[^a-z0-9]+', '-', 'g')) <> ''
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE public.products p SET brand_id = b.id
  FROM public.brands b WHERE lower(trim(p.brand)) = lower(b.name) AND p.brand_id IS NULL;
