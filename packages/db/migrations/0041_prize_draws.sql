CREATE TABLE "prize_draws" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"order_id" uuid,
	"prize" jsonb NOT NULL,
	"coupon_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prize_draws_kind" CHECK ("prize_draws"."kind" in ('scratch', 'spin'))
);
--> statement-breakpoint
ALTER TABLE "prize_draws" ADD CONSTRAINT "prize_draws_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prize_draws" ADD CONSTRAINT "prize_draws_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prize_draws" ADD CONSTRAINT "prize_draws_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prize_draws_user_kind_uq" ON "prize_draws" USING btree ("user_id","kind");--> statement-breakpoint
CREATE INDEX "prize_draws_created_idx" ON "prize_draws" USING btree ("created_at");--> statement-breakpoint
-- Prize draws (D-187): customers read their own plays; only the server writes.
ALTER TABLE public.prize_draws ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_read ON public.prize_draws FOR SELECT TO authenticated
  USING (user_id = auth.uid());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.prize_draws FROM anon, authenticated;
