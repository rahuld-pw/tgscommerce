import 'server-only';
import { cookies } from 'next/headers';
import { recordReferral, REFERRAL_CODE_RE } from '@gk/core';
import { logger } from '@gk/logger';
import { db } from './db';

/** Cookie set by /r/<code>; recorded once the visitor has an account (D-131). */
export const REFERRAL_COOKIE = 'gk_ref';

export async function setReferralCookie(code: string): Promise<boolean> {
  const c = code.toUpperCase();
  if (!REFERRAL_CODE_RE.test(c)) return false;
  (await cookies()).set(REFERRAL_COOKIE, c, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return true;
}

/** After sign-in or sign-up: link the account to the friend who invited it (first time only). */
export async function claimReferral(userId: string): Promise<void> {
  const jar = await cookies();
  const code = jar.get(REFERRAL_COOKIE)?.value;
  if (!code) return;
  try {
    await recordReferral(db(), userId, code);
  } catch (e) {
    logger.warn({ err: e }, 'referral not recorded');
  }
  jar.delete(REFERRAL_COOKIE);
}
