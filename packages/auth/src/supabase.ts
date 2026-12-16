import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AuthError, type AuthProvider, type VerifiedIdentity } from './types';

export interface SupabaseAuthOptions {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

/**
 * Supabase Auth adapter. Supabase only proves identity (SMS OTP via its configured SMS
 * provider, or email/password); the app then issues its own session (see session.ts).
 */
export function createSupabaseAuthProvider(opts: SupabaseAuthOptions): AuthProvider {
  const clientOpts = { auth: { persistSession: false, autoRefreshToken: false } };
  const anon: SupabaseClient = createClient(opts.url, opts.anonKey, clientOpts);
  const admin: SupabaseClient = createClient(opts.url, opts.serviceRoleKey, clientOpts);

  const toIdentity = (u: {
    id: string;
    phone?: string | null;
    email?: string | null;
  }): VerifiedIdentity => ({
    userId: u.id,
    phone: u.phone ? (u.phone.startsWith('+') ? u.phone : `+${u.phone}`) : null,
    email: u.email ?? null,
  });

  return {
    name: 'supabase',

    async requestPhoneOtp(phone) {
      const { error } = await anon.auth.signInWithOtp({ phone });
      if (error)
        throw new AuthError(
          error.status === 429 ? 'rate_limited' : 'provider_error',
          error.message,
        );
    },

    async verifyPhoneOtp(phone, otp) {
      const { data, error } = await anon.auth.verifyOtp({ phone, token: otp, type: 'sms' });
      if (error || !data.user) throw new AuthError('invalid_otp', error?.message);
      return toIdentity(data.user);
    },

    async requestEmailOtp(email) {
      // The Supabase email template must show {{ .Token }} (a code, not only a magic link).
      const { error } = await anon.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true },
      });
      if (error)
        throw new AuthError(
          error.status === 429 ? 'rate_limited' : 'provider_error',
          error.message,
        );
    },

    async verifyEmailOtp(email, otp) {
      const { data, error } = await anon.auth.verifyOtp({ email, token: otp, type: 'email' });
      if (error || !data.user) throw new AuthError('invalid_otp', error?.message);
      return toIdentity(data.user);
    },

    async signInWithPassword(email, password) {
      const { data, error } = await anon.auth.signInWithPassword({ email, password });
      if (error || !data.user) throw new AuthError('invalid_credentials', error?.message);
      return toIdentity(data.user);
    },

    async createUser({ email, password, phone }) {
      const { data, error } = await admin.auth.admin.createUser({
        ...(email ? { email, email_confirm: true } : {}),
        ...(phone ? { phone, phone_confirm: true } : {}),
        ...(password ? { password } : {}),
      });
      if (error || !data.user) throw new AuthError('provider_error', error?.message);
      return toIdentity(data.user);
    },
  };
}
