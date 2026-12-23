CREATE TABLE "store_credit_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"credit_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"checkout_session_id" uuid,
	"order_id" uuid,
	"refund_id" uuid,
	"created_by" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_credit_moves_kind" CHECK ("store_credit_moves"."kind" in ('issue', 'hold', 'release', 'refund', 'void')),
	CONSTRAINT "store_credit_moves_amount" CHECK ("store_credit_moves"."amount_paise" <> 0)
);
--> statement-breakpoint
CREATE TABLE "store_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"code_hash" text NOT NULL,
	"code_cipher" text NOT NULL,
	"last4" text NOT NULL,
	"user_id" uuid,
	"school_id" uuid,
	"initial_paise" integer NOT NULL,
	"balance_paise" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone,
	"note" text,
	"issued_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_credits_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "store_credits_kind" CHECK ("store_credits"."kind" in ('gift_card', 'credit_note')),
	CONSTRAINT "store_credits_status" CHECK ("store_credits"."status" in ('active', 'void')),
	CONSTRAINT "store_credits_amounts" CHECK ("store_credits"."initial_paise" > 0 and "store_credits"."balance_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "refunds" DROP CONSTRAINT "refunds_method";--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD COLUMN "credit_id" uuid;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD COLUMN "credit_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "store_credit_moves" ADD CONSTRAINT "store_credit_moves_credit_id_store_credits_id_fk" FOREIGN KEY ("credit_id") REFERENCES "public"."store_credits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_credit_moves" ADD CONSTRAINT "store_credit_moves_checkout_session_id_checkout_sessions_id_fk" FOREIGN KEY ("checkout_session_id") REFERENCES "public"."checkout_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_credit_moves" ADD CONSTRAINT "store_credit_moves_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_credit_moves" ADD CONSTRAINT "store_credit_moves_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_credits" ADD CONSTRAINT "store_credits_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_credits" ADD CONSTRAINT "store_credits_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_credit_moves_credit_idx" ON "store_credit_moves" USING btree ("credit_id","created_at");--> statement-breakpoint
CREATE INDEX "store_credit_moves_session_idx" ON "store_credit_moves" USING btree ("checkout_session_id");--> statement-breakpoint
CREATE INDEX "store_credits_user_idx" ON "store_credits" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_credit_id_store_credits_id_fk" FOREIGN KEY ("credit_id") REFERENCES "public"."store_credits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_credit" CHECK ("checkout_sessions"."credit_paise" >= 0 and "checkout_sessions"."credit_paise" <= "checkout_sessions"."total_paise");--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_method" CHECK ("refunds"."method" in ('provider', 'manual', 'credit'));--> statement-breakpoint
-- Gift cards and credit notes (D-158): admins manage them; a customer may read credits tied to
-- them. Checkout and refunds use them through server services on the owner connection.
ALTER TABLE public.store_credits ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_all ON public.store_credits FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin());--> statement-breakpoint
CREATE POLICY owner_read ON public.store_credits FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint
REVOKE TRUNCATE ON public.store_credits FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.store_credits FROM anon;--> statement-breakpoint
ALTER TABLE public.store_credit_moves ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_read ON public.store_credit_moves FOR SELECT TO authenticated USING (app.is_admin());--> statement-breakpoint
CREATE POLICY admin_insert ON public.store_credit_moves FOR INSERT TO authenticated WITH CHECK (app.is_admin());--> statement-breakpoint
REVOKE TRUNCATE ON public.store_credit_moves FROM anon, authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.store_credit_moves FROM anon;--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.store_credit_moves FROM authenticated;--> statement-breakpoint
CREATE TRIGGER store_credit_moves_append_only BEFORE UPDATE OR DELETE ON public.store_credit_moves
  FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();
