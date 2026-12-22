import type { AppRole } from '@gk/validators';

/** What an auth provider proves: this person controls this phone/email. */
export interface VerifiedIdentity {
  /** Stable user id from the provider (becomes profiles.id). */
  userId: string;
  phone?: string | null;
  email?: string | null;
}

export interface AuthProvider {
  readonly name: 'supabase' | 'fake' | 'app';
  /** Send a one-time code to an E.164 phone number. */
  requestPhoneOtp(phone: string): Promise<void>;
  /** Verify the code; throws AuthError('invalid_otp') on mismatch or expiry. */
  verifyPhoneOtp(phone: string, otp: string): Promise<VerifiedIdentity>;
  /** Send a one-time code to an email address (lowercased). */
  requestEmailOtp(email: string): Promise<void>;
  /** Verify an emailed code; throws AuthError('invalid_otp') on mismatch or expiry. */
  verifyEmailOtp(email: string, otp: string): Promise<VerifiedIdentity>;
  /** Staff login; throws AuthError('invalid_credentials'). */
  signInWithPassword(email: string, password: string): Promise<VerifiedIdentity>;
  /** Admin: create (or fetch) a user with email/password and/or phone. Used by seeds and user admin. */
  createUser(input: {
    email?: string;
    password?: string;
    phone?: string;
  }): Promise<VerifiedIdentity>;
}

export interface RoleGrant {
  role: AppRole;
  locationId: string | null;
  /** School partners only (D-132). */
  schoolId?: string | null;
}

export interface SessionUser {
  userId: string;
  sessionId: string;
  phone: string | null;
  email: string | null;
  fullName: string | null;
  roles: RoleGrant[];
}

export type AuthErrorCode =
  | 'invalid_phone'
  | 'invalid_email'
  | 'invalid_otp'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'blocked'
  | 'unauthenticated'
  | 'forbidden'
  | 'provider_error';

export class AuthError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message?: string,
    public readonly retryAfter?: number,
  ) {
    super(message ?? code);
    this.name = 'AuthError';
  }
}

/**
 * `instanceof AuthError` fails when a bundler includes this package twice (Next.js can put a
 * module in more than one server chunk), so check the shape instead.
 */
export function isAuthError(err: unknown): err is AuthError {
  return (
    err instanceof AuthError ||
    (err instanceof Error &&
      err.name === 'AuthError' &&
      typeof (err as { code?: unknown }).code === 'string')
  );
}
