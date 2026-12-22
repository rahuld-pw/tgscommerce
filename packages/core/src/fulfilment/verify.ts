import { schema, sql } from '@gk/db';
import {
  codeMatches,
  decryptCode,
  encryptCode,
  hashCode,
  newCode,
  PICKUP_PURPOSE,
} from '../checkout/codes';
import { DomainError } from '../errors';
import type { FxContext } from './context';

/**
 * Pickup codes and delivery OTPs (CLAUDE.md rule 10): HMAC with the pepper, last-2-digit hint,
 * 5 wrong tries lock the code for 15 minutes, every attempt is logged.
 */
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
export const OTP_PURPOSE = 'delivery_otp';
export { PICKUP_PURPOSE } from '../checkout/codes';

export type CodeRow = typeof schema.verificationCodes.$inferSelect;

export async function liveCode(
  fx: FxContext,
  shipmentId: string,
  kind: 'pickup_code' | 'delivery_otp',
): Promise<CodeRow | null> {
  const [row] = await fx.tx
    .select()
    .from(schema.verificationCodes)
    .where(
      sql`${schema.verificationCodes.shipmentId} = ${shipmentId} and ${schema.verificationCodes.kind} = ${kind} and ${schema.verificationCodes.consumedAt} is null`,
    )
    .for('update');
  return row ?? null;
}

export interface VerifyOutcome {
  ok: boolean;
  attemptsLeft: number;
  lockedUntil: Date | null;
}

/**
 * Check a code against its row. Writes a verification_attempts row whatever the result and
 * locks the code after the fifth consecutive miss. A locked or expired code always fails.
 * The caller must commit the attempt even when it reports failure (no throw here).
 */
export async function checkCode(
  fx: FxContext,
  row: CodeRow,
  code: string,
  pepper: string,
  ip: string | null,
): Promise<VerifyOutcome> {
  const purpose = row.kind === 'pickup_code' ? PICKUP_PURPOSE : OTP_PURPOSE;
  const actorId = fx.actor.kind === 'user' ? fx.actor.user.userId : null;
  if (row.lockedUntil && row.lockedUntil > fx.now) {
    await fx.tx
      .insert(schema.verificationAttempts)
      .values({ verificationCodeId: row.id, actorId, success: false, ip });
    return { ok: false, attemptsLeft: 0, lockedUntil: row.lockedUntil };
  }
  const expired = row.expiresAt != null && row.expiresAt <= fx.now;
  const ok = !expired && /^\d{4,6}$/.test(code) && codeMatches(pepper, purpose, code, row.codeHash);
  await fx.tx
    .insert(schema.verificationAttempts)
    .values({ verificationCodeId: row.id, actorId, success: ok, ip });
  // A lock that has run out starts a fresh count.
  const prior = row.lockedUntil && row.lockedUntil <= fx.now ? 0 : row.attempts;
  const attempts = ok ? 0 : prior + 1;
  const lockedUntil =
    !ok && attempts >= MAX_TRIES ? new Date(fx.now.getTime() + LOCK_MINUTES * 60_000) : null;
  await fx.tx
    .update(schema.verificationCodes)
    .set({ attempts, lockedUntil, updatedAt: fx.now })
    .where(sql`${schema.verificationCodes.id} = ${row.id}`);
  return { ok, attemptsLeft: ok ? MAX_TRIES : Math.max(0, MAX_TRIES - attempts), lockedUntil };
}

export async function consumeCode(fx: FxContext, row: CodeRow) {
  await fx.tx
    .update(schema.verificationCodes)
    .set({
      consumedAt: fx.now,
      consumedBy: fx.actor.kind === 'user' ? fx.actor.user.userId : null,
      updatedAt: fx.now,
    })
    .where(sql`${schema.verificationCodes.id} = ${row.id}`);
}

export interface CodeMiss {
  ok: false;
  attemptsLeft: number;
  lockedUntil: Date | null;
}
export const miss = (o: VerifyOutcome): CodeMiss => ({
  ok: false,
  attemptsLeft: o.attemptsLeft,
  lockedUntil: o.lockedUntil,
});

/** Wrong-code error carrying what the screen needs to show. */
export function wrongCode(
  o: Pick<VerifyOutcome, 'attemptsLeft' | 'lockedUntil'>,
  what: 'pickup code' | 'OTP',
): DomainError {
  return o.lockedUntil
    ? new DomainError(
        'code_locked',
        `too many wrong tries; the ${what} is locked for ${LOCK_MINUTES} minutes`,
        429,
        {
          lockedUntil: o.lockedUntil.toISOString(),
        },
      )
    : new DomainError('code_wrong', `that ${what} is not right`, 422, {
        attemptsLeft: o.attemptsLeft,
      });
}

/** Issue a fresh delivery OTP (any previous live one is retired). */
export async function issueDeliveryOtp(
  fx: FxContext,
  shipmentId: string,
  pepper: string,
  ttlMinutes: number,
) {
  await fx.tx
    .update(schema.verificationCodes)
    .set({ consumedAt: fx.now, updatedAt: fx.now })
    .where(
      sql`${schema.verificationCodes.shipmentId} = ${shipmentId} and ${schema.verificationCodes.kind} = 'delivery_otp' and ${schema.verificationCodes.consumedAt} is null`,
    );
  const code = newCode();
  await fx.tx.insert(schema.verificationCodes).values({
    shipmentId,
    kind: 'delivery_otp',
    codeHash: hashCode(pepper, OTP_PURPOSE, code),
    hint: code.slice(-2),
    codeCipher: encryptCode(pepper, code),
    expiresAt: new Date(fx.now.getTime() + ttlMinutes * 60_000),
    sendCount: 1,
    lastSentAt: fx.now,
  });
}

/** The plain code for the customer's own screens (never logged or queued). */
export function revealCode(
  pepper: string,
  row: Pick<CodeRow, 'codeCipher'> | null | undefined,
): string | null {
  return row?.codeCipher ? decryptCode(pepper, row.codeCipher) : null;
}

/** What the customer's delivery QR encodes (D-126): the agent scans it instead of typing. */
export const deliveryQrPayload = (shipmentNo: string, otp: string) =>
  `GKDELIVER:${shipmentNo}:${otp}`;

/**
 * The 6-digit code from what the agent entered or scanned: a delivery QR for this shipment, or
 * a typed code. A QR for another shipment is refused, so a scan at the wrong door never counts
 * as an attempt.
 */
export function deliveryCodeFrom(input: string, shipmentNo: string): string {
  const raw = input.trim();
  const qr = /^GKDELIVER:([A-Z0-9/-]+):(\d{6})$/i.exec(raw);
  if (qr) {
    if (qr[1]!.toUpperCase() !== shipmentNo.toUpperCase())
      throw new DomainError('wrong_shipment', 'this QR code is for another delivery', 422);
    return qr[2]!;
  }
  return raw.replace(/\D/g, '');
}
