-- Human-readable transfer numbers (TR-000001). Sequences need no RLS; gaps are acceptable.
CREATE SEQUENCE IF NOT EXISTS public.stock_transfer_no_seq START 1;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE public.stock_transfer_no_seq TO authenticated;--> statement-breakpoint

-- In-transit check: inventory_levels.in_transit_in must equal the quantity dispatched on
-- transfers that are still in transit. Returns the number of (sku, location) rows that differ.
CREATE OR REPLACE FUNCTION app.in_transit_mismatches() RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT count(*)::int FROM (
    SELECT coalesce(l.sku_id, t.sku_id), coalesce(l.location_id, t.location_id)
    FROM (SELECT sku_id, location_id, in_transit_in FROM public.inventory_levels WHERE in_transit_in <> 0) l
    FULL JOIN (
      SELECT i.sku_id, x.to_location_id AS location_id, sum(coalesce(i.qty_dispatched, 0))::int AS qty
      FROM public.stock_transfers x JOIN public.stock_transfer_items i ON i.transfer_id = x.id
      WHERE x.status = 'dispatched'
      GROUP BY i.sku_id, x.to_location_id
      HAVING sum(coalesce(i.qty_dispatched, 0)) <> 0
    ) t ON t.sku_id = l.sku_id AND t.location_id = l.location_id
    WHERE coalesce(l.in_transit_in, 0) <> coalesce(t.qty, 0)
  ) d
$$;
