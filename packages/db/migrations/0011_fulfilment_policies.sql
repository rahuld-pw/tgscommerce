-- Customers read their own orders' pickup codes and delivery OTPs (the plain code is decrypted
-- on the server; DECISIONS D-058, D-071).
DROP POLICY IF EXISTS own_read ON public.verification_codes;--> statement-breakpoint
CREATE POLICY own_read ON public.verification_codes FOR SELECT TO authenticated
  USING (kind IN ('pickup_code', 'delivery_otp') AND EXISTS (
    SELECT 1 FROM public.shipments s JOIN public.orders o ON o.id = s.order_id
    WHERE s.id = shipment_id AND o.user_id = auth.uid()));
