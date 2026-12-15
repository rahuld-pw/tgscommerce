ALTER TABLE "shipment_items" ADD COLUMN "source_location_id" uuid;--> statement-breakpoint
ALTER TABLE "shipment_items" ADD COLUMN "held_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_source_location_id_locations_id_fk" FOREIGN KEY ("source_location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_held" CHECK ("shipment_items"."held_qty" >= 0 and "shipment_items"."held_qty" <= "shipment_items"."quantity");--> statement-breakpoint
-- Existing (pre-Phase 6) shipment items: confirmed shipments hold all their stock at their own location.
UPDATE "shipment_items" si SET held_qty = si.quantity, source_location_id = s.location_id
  FROM "shipments" s
 WHERE s.id = si.shipment_id AND s.status NOT IN ('awaiting_transfer', 'delivered', 'cancelled', 'expired');
