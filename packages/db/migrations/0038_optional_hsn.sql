ALTER TABLE "products" ALTER COLUMN "hsn_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "hsn_code" DROP NOT NULL;