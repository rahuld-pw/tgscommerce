import type { Database } from '@gk/db';
import type { ServerEnv } from '@gk/validators';
import { createAppAuthProvider, type OtpDelivery } from './app';
import { createFakeAuthProvider } from './fake';
import { createSupabaseAuthProvider } from './supabase';
import type { AuthProvider } from './types';

export * from './types';
export * from './roles';
export * from './session';
export * from './service';
export { clientIpFromHeaders } from './client-ip';
export { hmacCode, safeEqualHex, randomDigits, hashPassword, verifyPassword } from './crypto';
export { createFakeAuthProvider } from './fake';
export { createAppAuthProvider, type OtpDelivery } from './app';
export { createOtpStore } from './otp-store';
export { createSupabaseAuthProvider } from './supabase';

/**
 * Pick the provider from env (AUTH_PROVIDER=app|supabase|fake). `deliver` sends the app
 * provider's login codes; without it, app auth refuses to send (seed and CLI need no delivery).
 */
export function createAuthProvider(
  env: Pick<
    ServerEnv,
    | 'AUTH_PROVIDER'
    | 'SUPABASE_URL'
    | 'SUPABASE_ANON_KEY'
    | 'SUPABASE_SERVICE_ROLE_KEY'
    | 'CODE_PEPPER'
    | 'FAKE_OTP_CODE'
  >,
  db: Database,
  deliver?: OtpDelivery,
): AuthProvider {
  if (env.AUTH_PROVIDER === 'app') {
    return createAppAuthProvider({
      db,
      pepper: env.CODE_PEPPER,
      deliver:
        deliver ??
        (async () => {
          throw new Error('login codes cannot be sent from here');
        }),
    });
  }
  if (env.AUTH_PROVIDER === 'supabase') {
    return createSupabaseAuthProvider({
      url: env.SUPABASE_URL!,
      anonKey: env.SUPABASE_ANON_KEY!,
      serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY!,
    });
  }
  return createFakeAuthProvider({ db, pepper: env.CODE_PEPPER, fixedOtp: env.FAKE_OTP_CODE });
}
export * from './login-methods';
