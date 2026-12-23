import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { type CartOwner, type CheckoutDeps, mergeGuestCart } from '@gk/core';
import { rateLimit } from '@gk/db';
import { clientInfo, currentUser } from './auth';
import { db } from './db';
import { env } from './env';
import { payments } from './services';

export const CART_COOKIE = 'gk_cart';
/** Guest carts from the mobile app send their token in this header. */
export const CART_HEADER = 'x-cart-token';
const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

async function guestToken(): Promise<string | null> {
  const h = (await headers()).get(CART_HEADER);
  if (h && TOKEN_RE.test(h)) return h;
  const c = (await cookies()).get(CART_COOKIE)?.value;
  return c && TOKEN_RE.test(c) ? c : null;
}

export const newGuestToken = () => randomBytes(24).toString('base64url');

/**
 * Whose cart this request works on: the signed-in user's, else the guest token's. With
 * `create`, a guest without a token gets one (cookie, 60 days). Returns null otherwise.
 */
export async function cartOwner(opts: { create?: boolean } = {}): Promise<CartOwner | null> {
  const user = await currentUser();
  if (user) return { userId: user.userId };
  const token = await guestToken();
  if (token) return { guestToken: token };
  if (!opts.create) return null;
  const fresh = newGuestToken();
  (await cookies()).set(CART_COOKIE, fresh, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 24 * 3600,
  });
  return { guestToken: fresh };
}

/** After sign-in: fold the guest cart into the user's and forget the guest token. */
export async function mergeCartAfterLogin(userId: string, token?: string | null) {
  const t = token ?? (await guestToken());
  if (!t) return;
  await mergeGuestCart(db(), t, userId);
  (await cookies()).delete(CART_COOKIE);
}

export async function checkoutDeps(): Promise<CheckoutDeps> {
  return { db: db(), payments: await payments(), pepper: env().CODE_PEPPER };
}

/** Gift card / credit note code tries: 10 per 10 minutes per user (D-158). */
export async function creditCheckAllowed(userId: string): Promise<boolean> {
  return (await rateLimit(db(), `credit:u:${userId}`, 10, 600)).allowed;
}

/** Coupon checks: 20 per 10 minutes per user (or IP when signed out), as for the quote API (D-052). */
export async function couponCheckAllowed(owner: CartOwner): Promise<boolean> {
  const who =
    'userId' in owner ? `u:${owner.userId}` : `ip:${(await clientInfo()).ip ?? 'unknown'}`;
  return (await rateLimit(db(), `coupon:${who}`, 20, 600)).allowed;
}
