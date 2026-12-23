/**
 * Which customer logins to offer (D-166). `CUSTOMER_LOGIN` says what the shop wants; phone
 * codes are only offered when they can actually be sent: an SMS provider is linked (Admin →
 * Integrations), or the auth provider sends its own SMS (Supabase), or test codes are fixed
 * (the fake provider, never in real production). Otherwise customers log in by email.
 */
export type CustomerLogin = 'phone' | 'email' | 'both';

export function phoneLoginReady(opts: {
  authProvider: 'app' | 'supabase' | 'fake';
  smsLinked: boolean;
}): boolean {
  return opts.authProvider !== 'app' || opts.smsLinked;
}

export function customerLoginMethods(
  configured: CustomerLogin,
  opts: { authProvider: 'app' | 'supabase' | 'fake'; smsLinked: boolean },
): CustomerLogin {
  if (configured === 'email' || phoneLoginReady(opts)) return configured;
  return 'email';
}
