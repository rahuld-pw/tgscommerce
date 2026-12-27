CREATE TABLE "funnel_events" (
	"day" date NOT NULL,
	"session_id" text NOT NULL,
	"step" text NOT NULL,
	"device" text NOT NULL,
	"school_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "funnel_events_day_session_id_step_pk" PRIMARY KEY("day","session_id","step"),
	CONSTRAINT "funnel_events_step" CHECK ("funnel_events"."step" in ('visit', 'product', 'cart', 'checkout', 'paid')),
	CONSTRAINT "funnel_events_device" CHECK ("funnel_events"."device" in ('phone', 'tablet', 'desktop', 'app'))
);
--> statement-breakpoint
ALTER TABLE "funnel_events" ADD CONSTRAINT "funnel_events_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "funnel_events_day_idx" ON "funnel_events" USING btree ("day","step");--> statement-breakpoint
-- Funnel events (D-192): written by the server on the owner connection; admins may read.
ALTER TABLE public.funnel_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY admin_read ON public.funnel_events FOR SELECT TO authenticated USING (app.is_admin());--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.funnel_events FROM anon, authenticated;
