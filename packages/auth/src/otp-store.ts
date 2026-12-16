import { type Database, eq, schema, sql } from '@gk/db';
import { hmacCode, randomDigits, safeEqualHex } from './crypto';
import { AuthError } from './types';

export const OTP_TTL_SECONDS = 300;
const MAX_ATTEMPTS = 5;

export type OtpIdentifier = `email:${string}` | `phone:${string}`;

/**
 * Login codes kept in `login_otps`: HMAC-hashed with the pepper, 5 minutes, at most 5 wrong
 * tries per code, deleted once used. A new request replaces the previous code.
 */
export function createOtpStore(db: Database, pepper: string) {
  const hash = (id: OtpIdentifier, code: string) => hmacCode(pepper, 'login-otp', `${id}:${code}`);
  return {
    /** Store a fresh code and return it for delivery (never log or persist the plain code). */
    async issue(id: OtpIdentifier, fixed?: string): Promise<string> {
      const code = fixed ?? randomDigits(6);
      const codeHash = hash(id, code);
      const expiresAt = sql`now() + make_interval(secs => ${OTP_TTL_SECONDS})`;
      await db
        .insert(schema.loginOtps)
        .values({ identifier: id, codeHash, expiresAt })
        .onConflictDoUpdate({
          target: schema.loginOtps.identifier,
          set: { codeHash, attempts: 0, expiresAt, createdAt: sql`now()` },
        });
      return code;
    },

    /** Check a code; throws AuthError('invalid_otp') on a miss, expiry or too many tries. */
    async consume(id: OtpIdentifier, code: string): Promise<void> {
      const row = await db.query.loginOtps.findFirst({
        where: eq(schema.loginOtps.identifier, id),
      });
      if (!row || row.expiresAt.getTime() < Date.now() || row.attempts >= MAX_ATTEMPTS)
        throw new AuthError('invalid_otp');
      if (!safeEqualHex(hash(id, code), row.codeHash)) {
        await db
          .update(schema.loginOtps)
          .set({ attempts: sql`${schema.loginOtps.attempts} + 1` })
          .where(eq(schema.loginOtps.identifier, id));
        throw new AuthError('invalid_otp');
      }
      // Single use: only the request that deletes the row wins.
      const used = await db
        .delete(schema.loginOtps)
        .where(eq(schema.loginOtps.identifier, id))
        .returning({ id: schema.loginOtps.identifier });
      if (used.length === 0) throw new AuthError('invalid_otp');
    },
  };
}
