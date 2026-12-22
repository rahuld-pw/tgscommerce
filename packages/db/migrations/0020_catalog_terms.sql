ALTER TYPE "public"."kit_stock_mode" ADD VALUE 'packed';--> statement-breakpoint
CREATE TABLE "catalog_terms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_terms_kind" CHECK ("catalog_terms"."kind" in ('board', 'stream', 'subject', 'medium', 'publisher', 'section'))
);
--> statement-breakpoint
CREATE TABLE "product_terms" (
	"product_id" uuid NOT NULL,
	"term_id" uuid NOT NULL,
	CONSTRAINT "product_terms_product_id_term_id_pk" PRIMARY KEY("product_id","term_id")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "author" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "isbn" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "edition" text;--> statement-breakpoint
ALTER TABLE "products" drop column "search_vector";--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (
        setweight(to_tsvector('simple', coalesce("products"."name", '')), 'A') ||
        setweight(to_tsvector('simple', coalesce("products"."brand", '') || ' ' || coalesce("products"."subject", '') || ' ' || coalesce("products"."author", '') || ' ' || coalesce("products"."isbn", '')), 'B') ||
        setweight(to_tsvector('simple', coalesce("products"."description", '')), 'C')) STORED;--> statement-breakpoint
ALTER TABLE "kits" ADD COLUMN "contents" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "product_terms" ADD CONSTRAINT "product_terms_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_terms" ADD CONSTRAINT "product_terms_term_id_catalog_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."catalog_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_terms_kind_slug" ON "catalog_terms" USING btree ("kind","slug");--> statement-breakpoint
CREATE INDEX "product_terms_term_idx" ON "product_terms" USING btree ("term_id");;--> statement-breakpoint
CREATE INDEX "products_search_idx" ON "products" USING gin ("search_vector");--> statement-breakpoint
-- Catalogue lists (D-123): anyone may read active terms and the product links (the storefront
-- only shows active products); central admins manage them through the audited catalogue service.
ALTER TABLE public.catalog_terms ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.catalog_terms FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.catalog_terms FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
REVOKE TRUNCATE ON public.catalog_terms FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.catalog_terms FROM anon;--> statement-breakpoint
ALTER TABLE public.product_terms ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.product_terms FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.product_terms FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
REVOKE TRUNCATE ON public.product_terms FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.product_terms FROM anon;--> statement-breakpoint
-- Carry the old free-text board / subject / language values over as terms and links.
INSERT INTO public.catalog_terms (kind, name, slug)
SELECT DISTINCT ON (kind, slug) kind, name, slug FROM (
  SELECT x.kind, trim(x.v) AS name,
    trim(both '-' from lower(regexp_replace(trim(x.v), '[^a-zA-Z0-9]+', '-', 'g'))) AS slug
  FROM public.products p,
    LATERAL (VALUES ('board', p.board), ('subject', p.subject), ('medium', p.language)) AS x(kind, v)
  WHERE coalesce(trim(x.v), '') <> ''
) t WHERE slug <> '' ORDER BY kind, slug, name
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO public.product_terms (product_id, term_id)
SELECT p.id, ct.id FROM public.products p,
  LATERAL (VALUES ('board', p.board), ('subject', p.subject), ('medium', p.language)) AS x(kind, v)
  JOIN public.catalog_terms ct ON ct.kind = x.kind
    AND ct.slug = trim(both '-' from lower(regexp_replace(trim(x.v), '[^a-zA-Z0-9]+', '-', 'g')))
WHERE coalesce(trim(x.v), '') <> ''
ON CONFLICT DO NOTHING;