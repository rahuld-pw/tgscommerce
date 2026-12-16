import type { Database } from '@gk/db';
import type { ServerEnv } from '@gk/validators';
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
export { createSupabaseAuthProvider } from './supabase';

/** Pick the provider from env (AUTH_PROVIDER=supabase|fake). */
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
): AuthProvider {
  if (env.AUTH_PROVIDER === 'supabase') {
    return createSupabaseAuthProvider({
      url: env.SUPABASE_URL!,
      anonKey: env.SUPABASE_ANON_KEY!,
      serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY!,
    });
  }
  return createFakeAuthProvider({ db, pepper: env.CODE_PEPPER, fixedOtp: env.FAKE_OTP_CODE });
}
