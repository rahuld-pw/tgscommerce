CREATE TABLE "preorder_packs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pack_no" text NOT NULL,
	"preorder_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"status" text DEFAULT 'packed' NOT NULL,
	"items" jsonb NOT NULL,
	"packed_by" uuid,
	"packed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	"release_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preorder_packs_pack_no_unique" UNIQUE("pack_no"),
	CONSTRAINT "preorder_packs_status" CHECK ("preorder_packs"."status" in ('packed', 'released')),
	CONSTRAINT "preorder_packs_reason" CHECK ("preorder_packs"."release_reason" is null or "preorder_packs"."release_reason" in ('unpacked', 'cancelled', 'ordered', 'expired'))
);
--> statement-breakpoint
ALTER TABLE "preorder_packs" ADD CONSTRAINT "preorder_packs_preorder_id_preorders_id_fk" FOREIGN KEY ("preorder_id") REFERENCES "public"."preorders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_packs" ADD CONSTRAINT "preorder_packs_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_packs" ADD CONSTRAINT "preorder_packs_packed_by_profiles_id_fk" FOREIGN KEY ("packed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "preorder_packs_live_uq" ON "preorder_packs" USING btree ("preorder_id") WHERE "preorder_packs"."status" = 'packed';--> statement-breakpoint
CREATE INDEX "preorder_packs_location_idx" ON "preorder_packs" USING btree ("location_id","status");--> statement-breakpoint
-- Pack ahead (D-170): staff of the store read its packs; only the server writes.
ALTER TABLE public.preorder_packs ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY store_read ON public.preorder_packs FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.preorder_packs FROM anon, authenticated;
