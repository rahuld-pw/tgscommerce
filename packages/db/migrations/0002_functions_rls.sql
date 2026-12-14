-- Helper functions, grants, RLS policies, append-only ledgers and integrity triggers.
-- Policy model: docs/PLAN.md §C. Default deny: RLS is enabled on every table; a table with no
-- policy for a role is invisible to it. The owner role (service path) bypasses RLS.

CREATE SCHEMA IF NOT EXISTS app;--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO anon, authenticated;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT auth.uid() $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.has_role(r public.app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = r)
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = auth.uid() AND role IN ('central_admin', 'super_admin')
  )
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'super_admin')
$$;--> statement-breakpoint

-- Locations where the user is store staff or store manager.
CREATE OR REPLACE FUNCTION app.staff_locations() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(array_agg(DISTINCT location_id), '{}') FROM public.user_roles
  WHERE user_id = auth.uid() AND role IN ('store_staff', 'store_manager') AND location_id IS NOT NULL
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.manager_locations() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(array_agg(DISTINCT location_id), '{}') FROM public.user_roles
  WHERE user_id = auth.uid() AND role = 'store_manager' AND location_id IS NOT NULL
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.agent_locations() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(array_agg(DISTINCT location_id), '{}') FROM public.user_roles
  WHERE user_id = auth.uid() AND role = 'delivery_agent' AND location_id IS NOT NULL
$$;--> statement-breakpoint

-- Can the current user see this shipment? (customer of the order, staff of its location, its agent, admin)
CREATE OR REPLACE FUNCTION app.can_see_shipment(s_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app.is_admin() OR EXISTS (
    SELECT 1 FROM public.shipments s JOIN public.orders o ON o.id = s.order_id
    WHERE s.id = s_id AND (
      o.user_id = auth.uid()
      OR s.location_id = ANY (app.staff_locations())
      OR s.agent_id = auth.uid()
    )
  )
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.can_see_order(o_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app.is_admin() OR EXISTS (
    SELECT 1 FROM public.orders o WHERE o.id = o_id AND o.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.shipments s
    WHERE s.order_id = o_id AND (s.location_id = ANY (app.staff_locations()) OR s.agent_id = auth.uid())
  )
$$;--> statement-breakpoint

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO anon, authenticated;--> statement-breakpoint

-- Table privileges: RLS decides which rows. anon only ever reads.
GRANT USAGE ON SCHEMA public TO anon, authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;--> statement-breakpoint
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated;--> statement-breakpoint

-- Enable RLS on every table in public, and give admins full access everywhere except where
-- a stricter rule follows (settings, user_roles, dev_* and rate_limits get no blanket policy).
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF t NOT IN ('settings', 'user_roles', 'dev_otps', 'dev_credentials', 'rate_limits', '__drizzle_migrations') THEN
      EXECUTE format(
        'CREATE POLICY admin_all ON public.%I FOR ALL TO authenticated USING (app.is_admin()) WITH CHECK (app.is_admin())',
        t
      );
    END IF;
  END LOOP;
END
$$;--> statement-breakpoint

-- Public catalogue (anon + authenticated, read only).
CREATE POLICY public_read ON public.pincodes FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
CREATE POLICY public_read ON public.categories FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.products FOR SELECT TO anon, authenticated USING (status = 'active');--> statement-breakpoint
CREATE POLICY public_read ON public.product_schools FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
CREATE POLICY public_read ON public.product_grades FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
CREATE POLICY public_read ON public.skus FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.product_images FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
CREATE POLICY public_read ON public.kits FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
CREATE POLICY public_read ON public.kit_components FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
CREATE POLICY public_read ON public.schools FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.locations FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.location_service_areas FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.offer_campaigns FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint
CREATE POLICY public_read ON public.offer_tiers FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.offer_campaigns c WHERE c.id = campaign_id AND c.active));--> statement-breakpoint
CREATE POLICY public_read ON public.offer_scopes FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.offer_campaigns c WHERE c.id = campaign_id AND c.active));--> statement-breakpoint
CREATE POLICY public_read ON public.shipping_fee_rules FOR SELECT TO anon, authenticated USING (active);--> statement-breakpoint

-- Own rows.
CREATE POLICY own_select ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());--> statement-breakpoint
CREATE POLICY own_insert ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());--> statement-breakpoint
CREATE POLICY own_update ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());--> statement-breakpoint
CREATE POLICY own_all ON public.addresses FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY own_all ON public.student_profiles FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY own_all ON public.push_tokens FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY own_all ON public.carts FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY own_all ON public.cart_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY own_select ON public.checkout_sessions FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY own_select ON public.coupon_redemptions FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint
CREATE POLICY own_select ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());--> statement-breakpoint

-- Role grants: everyone reads their own; super admin manages all; central admin manages non-admin roles.
CREATE POLICY own_select ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid() OR app.is_admin());--> statement-breakpoint
CREATE POLICY super_admin_all ON public.user_roles FOR ALL TO authenticated USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY central_admin_manage ON public.user_roles FOR ALL TO authenticated
  USING (app.has_role('central_admin') AND role NOT IN ('central_admin', 'super_admin'))
  WITH CHECK (app.has_role('central_admin') AND role NOT IN ('central_admin', 'super_admin'));--> statement-breakpoint

-- Settings: admins read, super admin writes.
CREATE POLICY admin_read ON public.settings FOR SELECT TO authenticated USING (app.is_admin());--> statement-breakpoint
CREATE POLICY super_admin_write ON public.settings FOR ALL TO authenticated USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint

-- Store-scoped inventory (read for staff/agents of that store; writes go through the service path).
CREATE POLICY store_read ON public.inventory_levels FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()) OR location_id = ANY (app.agent_locations()));--> statement-breakpoint
CREATE POLICY store_read ON public.inventory_movements FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()));--> statement-breakpoint
CREATE POLICY store_read ON public.purchase_receipts FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()));--> statement-breakpoint
CREATE POLICY store_read ON public.purchase_receipt_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.purchase_receipts r WHERE r.id = receipt_id AND r.location_id = ANY (app.staff_locations())));--> statement-breakpoint
CREATE POLICY store_read ON public.stock_transfers FOR SELECT TO authenticated
  USING (from_location_id = ANY (app.staff_locations()) OR to_location_id = ANY (app.staff_locations()));--> statement-breakpoint
CREATE POLICY store_read ON public.stock_transfer_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.stock_transfers x WHERE x.id = transfer_id
    AND (x.from_location_id = ANY (app.staff_locations()) OR x.to_location_id = ANY (app.staff_locations()))));--> statement-breakpoint
CREATE POLICY store_all ON public.stock_counts FOR ALL TO authenticated
  USING (location_id = ANY (app.staff_locations())) WITH CHECK (location_id = ANY (app.staff_locations()));--> statement-breakpoint
CREATE POLICY store_all ON public.stock_count_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.stock_counts c WHERE c.id = count_id AND c.location_id = ANY (app.staff_locations())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.stock_counts c WHERE c.id = count_id AND c.location_id = ANY (app.staff_locations())));--> statement-breakpoint
CREATE POLICY store_read ON public.kit_assemblies FOR SELECT TO authenticated
  USING (location_id = ANY (app.staff_locations()));--> statement-breakpoint

-- Orders and fulfilment.
CREATE POLICY visible_read ON public.orders FOR SELECT TO authenticated USING (app.can_see_order(id));--> statement-breakpoint
CREATE POLICY visible_read ON public.order_items FOR SELECT TO authenticated USING (app.can_see_order(order_id));--> statement-breakpoint
CREATE POLICY visible_read ON public.shipments FOR SELECT TO authenticated USING (app.can_see_shipment(id));--> statement-breakpoint
CREATE POLICY visible_read ON public.shipment_items FOR SELECT TO authenticated USING (app.can_see_shipment(shipment_id));--> statement-breakpoint
CREATE POLICY visible_read ON public.shipment_events FOR SELECT TO authenticated USING (app.can_see_shipment(shipment_id));--> statement-breakpoint
CREATE POLICY visible_read ON public.shipment_tracking_events FOR SELECT TO authenticated USING (app.can_see_shipment(shipment_id));--> statement-breakpoint
CREATE POLICY visible_read ON public.delivery_proofs FOR SELECT TO authenticated USING (app.can_see_shipment(shipment_id));--> statement-breakpoint
CREATE POLICY visible_read ON public.invoices FOR SELECT TO authenticated USING (app.can_see_shipment(shipment_id));--> statement-breakpoint
CREATE POLICY own_read ON public.payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.checkout_sessions c WHERE c.id = checkout_session_id AND c.user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY own_read ON public.refunds FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY visible_read ON public.returns FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
    OR (shipment_id IS NOT NULL AND app.can_see_shipment(shipment_id)));--> statement-breakpoint
CREATE POLICY visible_read ON public.return_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.returns r WHERE r.id = return_id));--> statement-breakpoint

-- Append-only tables: block UPDATE and DELETE for everyone, including the owner.
CREATE OR REPLACE FUNCTION app.forbid_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END
$$;--> statement-breakpoint
CREATE TRIGGER inventory_movements_append_only BEFORE UPDATE OR DELETE ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();--> statement-breakpoint
CREATE TRIGGER shipment_events_append_only BEFORE UPDATE OR DELETE ON public.shipment_events
  FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();--> statement-breakpoint

-- Offer tiers in one campaign must not overlap.
ALTER TABLE public.offer_tiers ADD CONSTRAINT offer_tiers_no_overlap EXCLUDE USING gist (
  campaign_id WITH =,
  tstzrange(starts_at, coalesce(ends_at, 'infinity'::timestamptz), '[)') WITH &&
);--> statement-breakpoint

-- Kit components must be plain SKUs, not kits.
CREATE OR REPLACE FUNCTION app.check_kit_component() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.kits WHERE sku_id = NEW.component_sku_id) THEN
    RAISE EXCEPTION 'kit component % is itself a kit', NEW.component_sku_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER kit_components_not_kit BEFORE INSERT OR UPDATE ON public.kit_components
  FOR EACH ROW EXECUTE FUNCTION app.check_kit_component();--> statement-breakpoint

-- Rebuild inventory levels from the ledger. Returns the number of (sku, location) rows that differed.
CREATE OR REPLACE FUNCTION app.rebuild_inventory_levels(apply boolean DEFAULT false) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE diffs integer;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _ledger ON COMMIT DROP AS
    SELECT sku_id, location_id, sum(qty_on_hand_delta)::int AS on_hand, sum(qty_reserved_delta)::int AS reserved
    FROM public.inventory_movements GROUP BY sku_id, location_id;
  SELECT count(*) INTO diffs FROM (
    SELECT coalesce(l.sku_id, g.sku_id), coalesce(l.location_id, g.location_id)
    FROM public.inventory_levels l
    FULL JOIN _ledger g ON g.sku_id = l.sku_id AND g.location_id = l.location_id
    WHERE coalesce(l.on_hand, 0) <> coalesce(g.on_hand, 0) OR coalesce(l.reserved, 0) <> coalesce(g.reserved, 0)
  ) d;
  IF apply AND diffs > 0 THEN
    UPDATE public.inventory_levels l SET on_hand = 0, reserved = 0, version = l.version + 1
      WHERE NOT EXISTS (SELECT 1 FROM _ledger g WHERE g.sku_id = l.sku_id AND g.location_id = l.location_id)
        AND (l.on_hand <> 0 OR l.reserved <> 0);
    INSERT INTO public.inventory_levels (sku_id, location_id, on_hand, reserved)
      SELECT sku_id, location_id, on_hand, reserved FROM _ledger
    ON CONFLICT (sku_id, location_id) DO UPDATE
      SET on_hand = excluded.on_hand, reserved = excluded.reserved, version = inventory_levels.version + 1;
  END IF;
  DROP TABLE IF EXISTS _ledger;
  RETURN diffs;
END
$$;
