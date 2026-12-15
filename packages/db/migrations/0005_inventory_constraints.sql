DROP INDEX "stock_count_items_count_idx";--> statement-breakpoint
DROP INDEX "stock_transfer_items_transfer_idx";--> statement-breakpoint
CREATE INDEX "inventory_levels_low_idx" ON "inventory_levels" USING btree ("location_id") WHERE "inventory_levels"."on_hand" - "inventory_levels"."reserved" <= "inventory_levels"."reorder_level" and "inventory_levels"."reorder_level" > 0;--> statement-breakpoint
CREATE INDEX "kit_assemblies_location_idx" ON "kit_assemblies" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_count_items_sku_uq" ON "stock_count_items" USING btree ("count_id","sku_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_transfer_items_sku_uq" ON "stock_transfer_items" USING btree ("transfer_id","sku_id");--> statement-breakpoint
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_counted" CHECK ("stock_count_items"."counted_qty" is null or "stock_count_items"."counted_qty" >= 0);