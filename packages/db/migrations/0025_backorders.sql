ALTER TYPE "public"."shipment_status" ADD VALUE 'awaiting_stock' BEFORE 'confirmed';--> statement-breakpoint
ALTER TABLE "skus" ADD COLUMN "backorder_days" integer;--> statement-breakpoint
ALTER TABLE "skus" ADD CONSTRAINT "skus_backorder_days" CHECK ("skus"."backorder_days" is null or "skus"."backorder_days" between 1 and 120);