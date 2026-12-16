-- Phase 10 hardening (DECISIONS D-099).
-- Customers may change only harmless columns of their own profile under RLS. Phone, email,
-- consent flags and is_blocked change only through server services on the owner connection
-- (consent changes are audited there), so a bug in a user-context path cannot unblock an
-- account or fake consent. Profiles are created by the auth service, never by the user role.
REVOKE INSERT, UPDATE ON public.profiles FROM authenticated;--> statement-breakpoint
GRANT UPDATE (full_name, locale, default_address_id, updated_at) ON public.profiles TO authenticated;--> statement-breakpoint
DROP POLICY IF EXISTS own_insert ON public.profiles;--> statement-breakpoint
-- The audit trail and the webhook log are never written or changed by the user role.
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.webhook_events, public.rate_limits, public.dev_otps, public.dev_credentials FROM authenticated;
