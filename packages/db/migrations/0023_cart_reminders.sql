ALTER TABLE "carts" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
-- Abandoned-cart reminders (D-157): the job scans active signed-in carts by last change.
CREATE INDEX carts_reminder_idx ON public.carts (updated_at) WHERE status = 'active' AND user_id IS NOT NULL;
