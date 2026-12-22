ALTER TYPE "public"."app_role" ADD VALUE 'school_partner';--> statement-breakpoint
ALTER TYPE "public"."payment_mode" ADD VALUE 'pay_at_store';--> statement-breakpoint
CREATE TABLE "booklist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booklist_id" uuid NOT NULL,
	"sku_id" uuid NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"optional" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"note" text,
	CONSTRAINT "booklist_items_qty" CHECK ("booklist_items"."quantity" between 1 and 50)
);
--> statement-breakpoint
CREATE TABLE "booklists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"grade" smallint NOT NULL,
	"academic_year" text NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"preorder_open" boolean DEFAULT false NOT NULL,
	"early_bird_bp" integer,
	"early_bird_until" timestamp with time zone,
	"offer_campaign_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booklists_status" CHECK ("booklists"."status" in ('draft', 'published', 'closed')),
	CONSTRAINT "booklists_grade" CHECK ("booklists"."grade" between -2 and 12),
	CONSTRAINT "booklists_early_bird" CHECK ("booklists"."early_bird_bp" is null or ("booklists"."early_bird_bp" > 0 and "booklists"."early_bird_bp" <= 5000))
);
--> statement-breakpoint
CREATE TABLE "loyalty_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"points" integer NOT NULL,
	"kind" text NOT NULL,
	"order_id" uuid,
	"refund_id" uuid,
	"coupon_id" uuid,
	"referral_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_ledger_points" CHECK ("loyalty_ledger"."points" <> 0),
	CONSTRAINT "loyalty_ledger_kind" CHECK ("loyalty_ledger"."kind" in ('earn', 'redeem', 'referral', 'reversal', 'adjust'))
);
--> statement-breakpoint
CREATE TABLE "preorder_items" (
	"preorder_id" uuid NOT NULL,
	"sku_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "preorder_items_preorder_id_sku_id_pk" PRIMARY KEY("preorder_id","sku_id"),
	CONSTRAINT "preorder_items_qty" CHECK ("preorder_items"."quantity" between 1 and 50)
);
--> statement-breakpoint
CREATE TABLE "preorders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booklist_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"student_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"notified_at" timestamp with time zone,
	"converted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preorders_status" CHECK ("preorders"."status" in ('open', 'notified', 'converted', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"referrer_id" uuid NOT NULL,
	"referee_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"order_id" uuid,
	"rewarded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referrals_referee_id_unique" UNIQUE("referee_id"),
	CONSTRAINT "referrals_status" CHECK ("referrals"."status" in ('pending', 'rewarded', 'void')),
	CONSTRAINT "referrals_not_self" CHECK ("referrals"."referrer_id" <> "referrals"."referee_id")
);
--> statement-breakpoint
CREATE TABLE "refill_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"link" text DEFAULT '/' NOT NULL,
	"category_id" uuid,
	"school_id" uuid,
	"grade_min" smallint,
	"grade_max" smallint,
	"send_on" date NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refill_reminders_status" CHECK ("refill_reminders"."status" in ('scheduled', 'sent', 'cancelled')),
	CONSTRAINT "refill_reminders_link" CHECK ("refill_reminders"."link" like '/%' and "refill_reminders"."link" not like '//%')
);
--> statement-breakpoint
DROP INDEX "user_roles_unique";--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "referral_code" text;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "section" text;--> statement-breakpoint
ALTER TABLE "user_roles" ADD COLUMN "school_id" uuid;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "pickup_slot_minutes" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "pickup_slot_capacity" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "daily_pack_target" integer;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "partner_share_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "private_label" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "checkout_addon" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "personalised" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "coupons" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "cart_items" ADD COLUMN "personalisation" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "personalisation" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "pickup_slot_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booklist_items" ADD CONSTRAINT "booklist_items_booklist_id_booklists_id_fk" FOREIGN KEY ("booklist_id") REFERENCES "public"."booklists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booklist_items" ADD CONSTRAINT "booklist_items_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booklists" ADD CONSTRAINT "booklists_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booklists" ADD CONSTRAINT "booklists_offer_campaign_id_offer_campaigns_id_fk" FOREIGN KEY ("offer_campaign_id") REFERENCES "public"."offer_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_items" ADD CONSTRAINT "preorder_items_preorder_id_preorders_id_fk" FOREIGN KEY ("preorder_id") REFERENCES "public"."preorders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_items" ADD CONSTRAINT "preorder_items_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_booklist_id_booklists_id_fk" FOREIGN KEY ("booklist_id") REFERENCES "public"."booklists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_id_profiles_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referee_id_profiles_id_fk" FOREIGN KEY ("referee_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refill_reminders" ADD CONSTRAINT "refill_reminders_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refill_reminders" ADD CONSTRAINT "refill_reminders_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refill_reminders" ADD CONSTRAINT "refill_reminders_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booklist_items_unique" ON "booklist_items" USING btree ("booklist_id","sku_id");--> statement-breakpoint
CREATE UNIQUE INDEX "booklists_school_grade_year" ON "booklists" USING btree ("school_id","grade","academic_year");--> statement-breakpoint
CREATE INDEX "loyalty_ledger_user_idx" ON "loyalty_ledger" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_ledger_earn_once" ON "loyalty_ledger" USING btree ("order_id") WHERE "loyalty_ledger"."kind" = 'earn';--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_ledger_reversal_once" ON "loyalty_ledger" USING btree ("refund_id") WHERE "loyalty_ledger"."kind" = 'reversal';--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_ledger_referral_once" ON "loyalty_ledger" USING btree ("referral_id","user_id") WHERE "loyalty_ledger"."kind" = 'referral';--> statement-breakpoint
CREATE INDEX "preorders_booklist_idx" ON "preorders" USING btree ("booklist_id","status");--> statement-breakpoint
CREATE INDEX "preorders_user_idx" ON "preorders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "referrals_referrer_idx" ON "referrals" USING btree ("referrer_id");--> statement-breakpoint
CREATE INDEX "refill_reminders_due_idx" ON "refill_reminders" USING btree ("status","send_on");--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_owner_user_id_profiles_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_roles_unique" ON "user_roles" USING btree ("user_id","role",coalesce("location_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("school_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_referral_code_unique" UNIQUE("referral_code");--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_school_required" CHECK (("user_roles"."role"::text = 'school_partner') = ("user_roles"."school_id" is not null));--> statement-breakpoint
-- Growth features (D-128 to D-134). Public: published booklists and their lines. Own read:
-- pre-orders, points and referrals (all writes go through audited server services). Admin
-- only: refill reminder campaigns.
ALTER TABLE public.booklists ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.booklists FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.booklists FOR SELECT TO anon, authenticated USING (status = 'published');--> statement-breakpoint
ALTER TABLE public.booklist_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.booklist_items FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY public_read ON public.booklist_items FOR SELECT TO anon, authenticated USING (
  EXISTS (SELECT 1 FROM public.booklists b WHERE b.id = booklist_id AND b.status = 'published'));--> statement-breakpoint
ALTER TABLE public.preorders ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.preorders FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY own_read ON public.preorders FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint
ALTER TABLE public.preorder_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.preorder_items FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY own_read ON public.preorder_items FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.preorders p WHERE p.id = preorder_id AND p.user_id = auth.uid()));--> statement-breakpoint
ALTER TABLE public.loyalty_ledger ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.loyalty_ledger FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY own_read ON public.loyalty_ledger FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint
CREATE TRIGGER loyalty_ledger_append_only BEFORE UPDATE OR DELETE ON public.loyalty_ledger
  FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();--> statement-breakpoint
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.referrals FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY own_read ON public.referrals FOR SELECT TO authenticated USING (referrer_id = auth.uid() OR referee_id = auth.uid());--> statement-breakpoint
ALTER TABLE public.refill_reminders ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.refill_reminders FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
REVOKE TRUNCATE ON public.booklists, public.booklist_items, public.preorders, public.preorder_items,
  public.loyalty_ledger, public.referrals, public.refill_reminders FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.booklists, public.booklist_items, public.preorders, public.preorder_items,
  public.loyalty_ledger, public.referrals, public.refill_reminders FROM anon;--> statement-breakpoint
CREATE INDEX shipments_pickup_slot_idx ON public.shipments (location_id, pickup_slot_at) WHERE pickup_slot_at IS NOT NULL;
