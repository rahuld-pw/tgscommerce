-- Order numbers GK-YYMMDD-NNNNN (date in IST + a global counter; gaps are acceptable).
CREATE SEQUENCE IF NOT EXISTS public.order_no_seq START 1;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE public.order_no_seq TO authenticated;--> statement-breakpoint

-- Customers read their own pickup code (decrypted server-side) through their orders.
CREATE POLICY own_read ON public.verification_codes FOR SELECT TO authenticated
  USING (kind = 'pickup_code' AND EXISTS (
    SELECT 1 FROM public.shipments s JOIN public.orders o ON o.id = s.order_id
    WHERE s.id = shipment_id AND o.user_id = auth.uid()));--> statement-breakpoint

-- One redemption row per checkout session and coupon.
CREATE UNIQUE INDEX IF NOT EXISTS coupon_redemptions_session_uq
  ON public.coupon_redemptions (checkout_session_id, coupon_id);
