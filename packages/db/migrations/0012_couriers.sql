ALTER TYPE "public"."return_source" ADD VALUE 'rto';--> statement-breakpoint
ALTER TYPE "public"."shipping_provider" ADD VALUE 'fake';--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "provider_order_id" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "courier_name" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "courier_booking_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "pickup_scheduled_for" date;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "ndr_reason" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "ndr_action" text;