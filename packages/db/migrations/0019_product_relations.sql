CREATE TABLE "product_relations" (
	"product_id" uuid NOT NULL,
	"related_product_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_relations_product_id_kind_related_product_id_pk" PRIMARY KEY("product_id","kind","related_product_id"),
	CONSTRAINT "product_relations_kind" CHECK ("product_relations"."kind" in ('cross_sell', 'related')),
	CONSTRAINT "product_relations_not_self" CHECK ("product_relations"."product_id" <> "product_relations"."related_product_id")
);
--> statement-breakpoint
ALTER TABLE "product_relations" ADD CONSTRAINT "product_relations_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_relations" ADD CONSTRAINT "product_relations_related_product_id_products_id_fk" FOREIGN KEY ("related_product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_relations_related_idx" ON "product_relations" USING btree ("related_product_id");--> statement-breakpoint
-- Hand-picked product links (D-109): anyone may read them (the storefront only shows active
-- products); central admins manage them through the audited catalogue service.
ALTER TABLE public.product_relations ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.product_relations FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.product_relations FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
REVOKE TRUNCATE ON public.product_relations FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.product_relations FROM anon;
