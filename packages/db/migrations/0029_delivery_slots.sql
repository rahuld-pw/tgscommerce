ALTER TABLE "locations" ADD COLUMN "delivery_windows" jsonb;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "delivery_window_capacity" integer;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "delivery_slot_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "delivery_slot_end" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipments_delivery_slot_idx" ON "shipments" USING btree ("location_id", "delivery_slot_start") WHERE "delivery_slot_start" IS NOT NULL;
