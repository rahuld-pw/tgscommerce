import { randomUUID } from 'node:crypto';
import { type Database, eq, schema, sql } from '@gk/db';
import { hashPassword, verifyPassword } from './crypto';
import { createOtpStore } from './otp-store';
import { AuthError, type AuthProvider, type VerifiedIdentity } from './types';

/** Delivers a login code. Throws when the channel is not set up (no email/SMS provider). */
export type OtpDelivery = (input: {
  channel: 'email' | 'sms';
  to: string;
  code: string;
}) => Promise<void>;

export interface AppAuthOptions {
  db: Database;
  pepper: string;
  deliver: OtpDelivery;
}

/**
 * Self-hosted auth (AUTH_PROVIDER=app, D-104): login codes live hashed in `login_otps` and are
 * sent through the app's own email/SMS providers; staff passwords are scrypt hashes in
 * `user_credentials`. Works the same on Supabase, a VPS Postgres or anywhere else.
 */
export function createAppAuthProvider(opts: AppAuthOptions): AuthProvider {
  const { db, pepper, deliver } = opts;
  const otps = createOtpStore(db, pepper);

  async function findOrCreate(
    by: { email: string } | { phone: string },
  ): Promise<VerifiedIdentity> {
    const where =
      'email' in by ? eq(schema.profiles.email, by.email) : eq(schema.profiles.phone, by.phone);
    const existing = await db.query.profiles.findFirst({ where });
    if (existing) return { userId: existing.id, phone: existing.phone, email: existing.email };
    const target = 'email' in by ? schema.profiles.email : schema.profiles.phone;
    const [row] = await db
      .insert(schema.profiles)
      .values({ id: randomUUID(), ...by })
      .onConflictDoUpdate({ target, set: { updatedAt: sql`now()` } })
      .returning();
    return { userId: row!.id, phone: row!.phone, email: row!.email };
  }

  async function send(channel: 'email' | 'sms', to: string, code: string) {
    try {
      await deliver({ channel, to, code });
    } catch (err) {
      throw new AuthError('provider_error', err instanceof Error ? err.message : String(err));
    }
  }

  return {
    name: 'app',

    async requestPhoneOtp(phone) {
      await send('sms', phone, await otps.issue(`phone:${phone}`));
    },

    async verifyPhoneOtp(phone, otp) {
      await otps.consume(`phone:${phone}`, otp);
      return findOrCreate({ phone });
    },

    async requestEmailOtp(email) {
      await send('email', email, await otps.issue(`email:${email}`));
    },

    async verifyEmailOtp(email, otp) {
      await otps.consume(`email:${email}`, otp);
      return findOrCreate({ email });
    },

    async signInWithPassword(email, password) {
      const profile = await db.query.profiles.findFirst({
        where: eq(schema.profiles.email, email),
      });
      const cred = profile
        ? await db.query.userCredentials.findFirst({
            where: eq(schema.userCredentials.userId, profile.id),
          })
        : undefined;
      if (!profile || !cred || !(await verifyPassword(password, cred.passwordHash)))
        throw new AuthError('invalid_credentials');
      return { userId: profile.id, phone: profile.phone, email: profile.email };
    },

    async createUser({ email, password, phone }) {
      const identity = email
        ? await findOrCreate({ email })
        : await findOrCreate({ phone: phone! });
      if (email && phone && !identity.phone) {
        await db
          .update(schema.profiles)
          .set({ phone })
          .where(eq(schema.profiles.id, identity.userId));
        identity.phone = phone;
      }
      if (password) {
        const passwordHash = await hashPassword(password);
        await db
          .insert(schema.userCredentials)
          .values({ userId: identity.userId, passwordHash })
          .onConflictDoUpdate({
            target: schema.userCredentials.userId,
            set: { passwordHash, updatedAt: sql`now()` },
          });
      }
      return identity;
    },
  };
}
