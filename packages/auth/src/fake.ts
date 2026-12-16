import { randomUUID } from 'node:crypto';
import { type Database, eq, schema, sql } from '@gk/db';
import { logger } from '@gk/logger';
import { hashPassword, hmacCode, randomDigits, safeEqualHex, verifyPassword } from './crypto';
import { createOtpStore } from './otp-store';
import { AuthError, type AuthProvider, type VerifiedIdentity } from './types';

const OTP_TTL_SECONDS = 300;
const MAX_ATTEMPTS = 5;

export interface FakeAuthOptions {
  db: Database;
  pepper: string;
  /** If set, every OTP equals this value (dev/test convenience). */
  fixedOtp?: string;
}

/**
 * Development/test provider: OTPs are generated locally and written to the log instead of
 * being sent; passwords live in dev_credentials. Refused in production by env validation.
 */
export function createFakeAuthProvider(opts: FakeAuthOptions): AuthProvider {
  const { db, pepper } = opts;
  const emailOtps = createOtpStore(db, pepper);

  async function findOrCreateByPhone(phone: string): Promise<VerifiedIdentity> {
    const existing = await db.query.profiles.findFirst({ where: eq(schema.profiles.phone, phone) });
    if (existing) return { userId: existing.id, phone, email: existing.email };
    const [row] = await db
      .insert(schema.profiles)
      .values({ id: randomUUID(), phone })
      .onConflictDoUpdate({ target: schema.profiles.phone, set: { phone } })
      .returning();
    return { userId: row!.id, phone, email: row!.email };
  }

  return {
    name: 'fake',

    async requestPhoneOtp(phone) {
      const code = opts.fixedOtp ?? randomDigits(6);
      const codeHash = hmacCode(pepper, 'dev-otp', `${phone}:${code}`);
      await db
        .insert(schema.devOtps)
        .values({
          phone,
          codeHash,
          expiresAt: sql`now() + make_interval(secs => ${OTP_TTL_SECONDS})`,
        })
        .onConflictDoUpdate({
          target: schema.devOtps.phone,
          set: {
            codeHash,
            attempts: 0,
            expiresAt: sql`now() + make_interval(secs => ${OTP_TTL_SECONDS})`,
          },
        });
      logger.warn({ phone: phone.slice(-4) }, `[fake-auth] OTP for ${phone}: ${code}`);
    },

    async verifyPhoneOtp(phone, otp) {
      const row = await db.query.devOtps.findFirst({ where: eq(schema.devOtps.phone, phone) });
      if (!row || row.expiresAt.getTime() < Date.now() || row.attempts >= MAX_ATTEMPTS) {
        throw new AuthError('invalid_otp');
      }
      const ok = safeEqualHex(hmacCode(pepper, 'dev-otp', `${phone}:${otp}`), row.codeHash);
      if (!ok) {
        await db
          .update(schema.devOtps)
          .set({ attempts: sql`${schema.devOtps.attempts} + 1` })
          .where(eq(schema.devOtps.phone, phone));
        throw new AuthError('invalid_otp');
      }
      await db.delete(schema.devOtps).where(eq(schema.devOtps.phone, phone));
      return findOrCreateByPhone(phone);
    },

    async requestEmailOtp(email) {
      const code = await emailOtps.issue(`email:${email}`, opts.fixedOtp);
      logger.warn({ email: email.slice(0, 2) }, `[fake-auth] OTP for ${email}: ${code}`);
    },

    async verifyEmailOtp(email, otp) {
      await emailOtps.consume(`email:${email}`, otp);
      const existing = await db.query.profiles.findFirst({
        where: eq(schema.profiles.email, email),
      });
      if (existing) return { userId: existing.id, phone: existing.phone, email };
      const [row] = await db
        .insert(schema.profiles)
        .values({ id: randomUUID(), email })
        .onConflictDoUpdate({ target: schema.profiles.email, set: { updatedAt: sql`now()` } })
        .returning();
      return { userId: row!.id, phone: row!.phone, email };
    },

    async signInWithPassword(email, password) {
      const profile = await db.query.profiles.findFirst({
        where: eq(schema.profiles.email, email),
      });
      if (!profile) throw new AuthError('invalid_credentials');
      const cred = await db.query.devCredentials.findFirst({
        where: eq(schema.devCredentials.userId, profile.id),
      });
      if (!cred || !(await verifyPassword(password, cred.passwordHash)))
        throw new AuthError('invalid_credentials');
      return { userId: profile.id, phone: profile.phone, email: profile.email };
    },

    async createUser({ email, password, phone }) {
      let profile =
        (email
          ? await db.query.profiles.findFirst({ where: eq(schema.profiles.email, email) })
          : undefined) ??
        (phone
          ? await db.query.profiles.findFirst({ where: eq(schema.profiles.phone, phone) })
          : undefined);
      if (!profile) {
        [profile] = await db
          .insert(schema.profiles)
          .values({ id: randomUUID(), email: email ?? null, phone: phone ?? null })
          .returning();
      }
      if (password) {
        const passwordHash = await hashPassword(password);
        await db
          .insert(schema.devCredentials)
          .values({ userId: profile!.id, passwordHash })
          .onConflictDoUpdate({ target: schema.devCredentials.userId, set: { passwordHash } });
      }
      return { userId: profile!.id, phone: profile!.phone, email: profile!.email };
    },
  };
}
