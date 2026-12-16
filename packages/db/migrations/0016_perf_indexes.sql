CREATE INDEX "inventory_movements_loc_idx" ON "inventory_movements" USING btree ("location_id","id");--> statement-breakpoint
CREATE INDEX "order_items_sku_idx" ON "order_items" USING btree ("sku_id");--> statement-breakpoint
CREATE INDEX "orders_placed_idx" ON "orders" USING btree ("placed_at");--> statement-breakpoint
CREATE INDEX "orders_coupon_idx" ON "orders" USING btree ("coupon_id") WHERE "orders"."coupon_id" is not null;--> statement-breakpoint
CREATE INDEX "refunds_shipment_idx" ON "refunds" USING btree ("shipment_id");--> statement-breakpoint
CREATE INDEX "return_items_order_item_idx" ON "return_items" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "returns_shipment_idx" ON "returns" USING btree ("shipment_id");--> statement-breakpoint
CREATE INDEX "shipment_items_order_item_idx" ON "shipment_items" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "shipments_consolidation_idx" ON "shipments" USING btree ("consolidation_transfer_id") WHERE "shipments"."consolidation_transfer_id" is not null;--> statement-breakpoint
CREATE INDEX "verification_attempts_created_idx" ON "verification_attempts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "webhook_events_received_idx" ON "webhook_events" USING btree ("received_at");