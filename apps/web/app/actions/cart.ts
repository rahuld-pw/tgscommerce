'use server';

import { pinFromForm } from '@/lib/map-pin';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  addToCart,
  cancelCheckout,
  DomainError,
  CreditError,
  checkCredit,
  quickAddToCart,
  quickRemoveFromCart,
  removeCartItem,
  saveAddress,
  setCartOptions,
  startCheckout,
  switchCartFulfilment,
  updateCartItem,
  verifyCheckoutCallback,
} from '@gk/core';
import { fakeCheckoutSignature, fakeId, fakePaymentsSecret } from '@gk/payments';
import { logger } from '@gk/logger';
import { z } from 'zod';
import { db } from '@/server/db';
import { cartOwner, checkoutDeps, couponCheckAllowed, creditCheckAllowed } from '@/server/cart';
import { clientInfo, requireUser } from '@/server/auth';
import { env } from '@/server/env';
import { trackStep } from '@/server/funnel';
import { payments, sendSoon } from '@/server/services';
import { currentLocation, setShopModeCookie, shopMode } from '@/server/location';
import { format, t } from '@/lib/i18n';

export type CartActionState = { ok: boolean; message: string; at: number } | null;

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' ? v.trim() : '';
};
const int = (fd: FormData, k: string) => {
  const n = Number(s(fd, k));
  return Number.isFinite(n) ? Math.trunc(n) : NaN;
};

function cartError(e: unknown): CartActionState {
  if (e instanceof DomainError) {
    const known = t.cart.errors as Record<string, string>;
    return { ok: false, message: known[e.code] ?? e.message, at: Date.now() };
  }
  logger.error({ err: e }, 'cart action failed');
  return { ok: false, message: t.cart.errors.generic, at: Date.now() };
}

/** "Only n available" when the server lowered the quantity to the stock (D-207). */
function limitedMessage(n: number | null): string | null {
  return n ? format(t.cart.limitedTo, { n }) : null;
}

/** "delivery" or "pickup:<locationId>". */
function fulfilment(v: string): {
  fulfilment: 'pickup' | 'delivery';
  pickupLocationId: string | null;
} {
  if (v.startsWith('pickup:')) return { fulfilment: 'pickup', pickupLocationId: v.slice(7) };
  return { fulfilment: 'delivery', pickupLocationId: null };
}

export async function addToCartAction(_: CartActionState, fd: FormData): Promise<CartActionState> {
  try {
    const owner = (await cartOwner({ create: true }))!;
    const seen = int(fd, 'seenPricePaise');
    const r = await addToCart(db(), owner, {
      pincode: (await currentLocation())?.pincode ?? null,
      skuId: s(fd, 'skuId'),
      quantity: int(fd, 'quantity') || 1,
      ...fulfilment(s(fd, 'fulfilment')),
      deselectedComponentIds: s(fd, 'deselected').split(',').filter(Boolean),
      seenPricePaise: Number.isFinite(seen) && seen > 0 ? seen : null,
    });
    await trackStep('cart');
    revalidatePath('/', 'layout');
    return { ok: true, message: limitedMessage(r.limitedTo) ?? t.cart.added, at: Date.now() };
  } catch (e) {
    return cartError(e);
  }
}

export type QuickCartState = {
  ok: boolean;
  message: string | null;
  at: number;
  quantities: Record<string, number> | null;
} | null;

/**
 * "Add", "+" and "−" on a product card (D-109, D-110). Sends the SKU id only; the server picks
 * delivery or pickup, re-checks availability and returns the cart's quantity per SKU.
 */
export async function quickCartAction(_: QuickCartState, fd: FormData): Promise<QuickCartState> {
  try {
    const skuId = s(fd, 'skuId');
    const owner = (await cartOwner({ create: true }))!;
    const quantities =
      s(fd, 'op') === 'remove'
        ? await quickRemoveFromCart(db(), owner, skuId)
        : await quickAddToCart(db(), owner, {
            skuId,
            pincode: (await currentLocation())?.pincode ?? null,
            prefer: await shopMode(),
          });
    if (s(fd, 'op') !== 'remove') await trackStep('cart');
    revalidatePath('/', 'layout');
    return { ok: true, message: null, at: Date.now(), quantities };
  } catch (e) {
    const known: Record<string, string> = {
      not_available_here: t.catalog.notHere,
      not_enough_stock: t.catalog.noMoreStock,
    };
    const code = e instanceof DomainError ? e.code : '';
    return {
      ok: false,
      message: known[code] ?? cartError(e)!.message,
      at: Date.now(),
      quantities: null,
    };
  }
}

export async function updateCartItemAction(
  _: CartActionState,
  fd: FormData,
): Promise<CartActionState> {
  try {
    const owner = await cartOwner();
    if (!owner) return cartError(new DomainError('not_found'));
    const how = s(fd, 'fulfilment');
    const openBox = fd.get('openBox');
    const r = await updateCartItem(db(), owner, s(fd, 'itemId'), {
      pincode: (await currentLocation())?.pincode ?? null,
      ...(s(fd, 'quantity') ? { quantity: int(fd, 'quantity') } : {}),
      ...(how ? fulfilment(how) : {}),
      ...(openBox !== null ? { openBox: openBox === 'on' || openBox === 'true' } : {}),
    });
    revalidatePath('/cart');
    revalidatePath('/checkout');
    return { ok: true, message: limitedMessage(r.limitedTo) ?? '', at: Date.now() };
  } catch (e) {
    return cartError(e);
  }
}

/**
 * Move the whole cart to store pickup or home delivery (D-125); the choice is also kept for
 * later adds. Lines that cannot go that way stay as they are.
 */
export async function switchFulfilmentAction(fd: FormData): Promise<void> {
  const to = s(fd, 'to') === 'delivery' ? 'delivery' : 'pickup';
  const [owner, loc] = await Promise.all([cartOwner(), currentLocation()]);
  await setShopModeCookie(to);
  if (owner && loc)
    await switchCartFulfilment(db(), owner, { to, pincode: loc.pincode }).catch((e: unknown) =>
      logger.warn({ err: e }, 'cart switch failed'),
    );
  revalidatePath('/', 'layout');
}

export async function removeCartItemAction(fd: FormData): Promise<void> {
  const owner = await cartOwner();
  if (owner) await removeCartItem(db(), owner, s(fd, 'itemId')).catch(() => undefined);
  revalidatePath('/', 'layout');
}

export async function cartOptionsAction(
  _: CartActionState,
  fd: FormData,
): Promise<CartActionState> {
  try {
    const owner = (await cartOwner({ create: true }))!;
    const intent = s(fd, 'intent');
    if (intent === 'coupon') {
      if (!(await couponCheckAllowed(owner)))
        return { ok: false, message: t.pricing.tooManyAttempts, at: Date.now() };
      await setCartOptions(db(), owner, { couponCode: s(fd, 'couponCode') });
    } else if (intent === 'removeCoupon') await setCartOptions(db(), owner, { couponCode: null });
    else if (intent === 'shipTogether')
      await setCartOptions(db(), owner, { shipTogether: fd.get('shipTogether') === 'on' });
    revalidatePath('/cart');
    revalidatePath('/checkout');
    return { ok: true, message: '', at: Date.now() };
  } catch (e) {
    return cartError(e);
  }
}

// ---------------------------------------------------------------- checkout

export type CheckoutActionState = {
  ok: false;
  code: string;
  message: string;
  at: number;
} | null;

function checkoutError(e: unknown): CheckoutActionState {
  if (e instanceof CreditError)
    return {
      ok: false,
      code: e.code,
      message: t.checkout.credit.problems[e.problem],
      at: Date.now(),
    };
  if (e instanceof DomainError) {
    const known = t.checkout.errors as Record<string, string>;
    return { ok: false, code: e.code, message: known[e.code] ?? e.message, at: Date.now() };
  }
  logger.error({ err: e }, 'checkout failed');
  return { ok: false, code: 'generic', message: t.checkout.errors.generic, at: Date.now() };
}

export async function startCheckoutAction(
  _: CheckoutActionState,
  fd: FormData,
): Promise<CheckoutActionState> {
  const user = await requireUser('/checkout');
  let target: string;
  try {
    const expected = int(fd, 'expectedTotalPaise');
    const creditCode =
      s(fd, 'paymentMode') === 'prepaid' || !s(fd, 'paymentMode') ? s(fd, 'creditCode') : '';
    if (creditCode && !(await creditCheckAllowed(user.userId)))
      return {
        ok: false,
        code: 'rate_limited',
        message: t.checkout.credit.tooMany,
        at: Date.now(),
      };
    const state = await startCheckout(await checkoutDeps(), {
      creditCode: creditCode || null,
      userId: user.userId,
      addressId: s(fd, 'addressId') || null,
      paymentMode:
        s(fd, 'paymentMode') === 'cod'
          ? 'cod'
          : s(fd, 'paymentMode') === 'pay_at_store'
            ? 'pay_at_store'
            : 'prepaid',
      idempotencyKey: s(fd, 'idempotencyKey'),
      expectedTotalPaise: Number.isFinite(expected) ? expected : null,
      ip: (await clientInfo()).ip,
    });
    await trackStep('checkout');
    if (state.orderNo) await trackStep('paid');
    target = state.orderNo
      ? `/orders/${state.orderNo}?placed=1`
      : `/checkout/pay/${state.sessionId}`;
  } catch (e) {
    return checkoutError(e);
  }
  sendSoon();
  revalidatePath('/', 'layout');
  redirect(target as Route);
}

export type CreditCheckState =
  | { ok: true; balancePaise: number; schoolName: string | null; expiresAt: string | null }
  | { ok: false; message: string }
  | null;

/** "Check balance" next to the gift card field (D-158). Rate-limited per user. */
export async function checkCreditAction(code: string): Promise<CreditCheckState> {
  const user = await requireUser('/checkout');
  if (!(await creditCheckAllowed(user.userId)))
    return { ok: false, message: t.checkout.credit.tooMany };
  try {
    const r = await checkCredit(db(), env().CODE_PEPPER, { code, userId: user.userId });
    return {
      ok: true,
      balancePaise: r.balancePaise,
      schoolName: r.schoolName,
      expiresAt: r.expiresAt,
    };
  } catch (e) {
    if (e instanceof CreditError)
      return { ok: false, message: t.checkout.credit.problems[e.problem] };
    throw e;
  }
}

export async function cancelCheckoutAction(fd: FormData): Promise<void> {
  const user = await requireUser('/cart');
  await cancelCheckout(await checkoutDeps(), user.userId, s(fd, 'sessionId')).catch(
    () => undefined,
  );
  revalidatePath('/', 'layout');
  redirect('/cart');
}

/** Razorpay Checkout handler result (browser) → verify the signature → order. */
export async function verifyPaymentAction(input: {
  sessionId: string;
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const user = await requireUser('/cart');
  try {
    const r = await verifyCheckoutCallback(await checkoutDeps(), user.userId, input);
    sendSoon();
    revalidatePath('/', 'layout');
    if (r.orderNo) {
      await trackStep('paid');
      return { ok: true, url: `/orders/${r.orderNo}?placed=1` };
    }
    return { ok: true, url: `/checkout/pay/${r.sessionId}?refunded=1` };
  } catch (e) {
    const err = checkoutError(e)!;
    return { ok: false, message: err.message };
  }
}

/**
 * Development/test payment page: "pays" with the fake provider by producing the same signed
 * callback Razorpay would. Refused unless the fake provider is configured.
 */
export async function fakePayAction(fd: FormData): Promise<void> {
  const user = await requireUser('/cart');
  if ((await payments()).name !== 'fake') throw new Error('fake payments are disabled');
  const sessionId = s(fd, 'sessionId');
  const providerOrderId = s(fd, 'providerOrderId');
  if (s(fd, 'outcome') === 'fail') {
    redirect(`/checkout/pay/${sessionId}?failed=1` as Route);
  }
  const providerPaymentId = fakeId('pay');
  const signature = fakeCheckoutSignature(
    fakePaymentsSecret(env().SESSION_SECRET),
    providerOrderId,
    providerPaymentId,
  );
  let url: string;
  try {
    const r = await verifyCheckoutCallback(await checkoutDeps(), user.userId, {
      sessionId,
      providerOrderId,
      providerPaymentId,
      signature,
    });
    url = r.orderNo ? `/orders/${r.orderNo}?placed=1` : `/checkout/pay/${sessionId}?refunded=1`;
    if (r.orderNo) await trackStep('paid');
    sendSoon();
  } catch (e) {
    logger.warn({ err: e }, 'fake payment failed');
    url = `/checkout/pay/${sessionId}?failed=1`;
  }
  revalidatePath('/', 'layout');
  redirect(url as Route);
}

export async function saveAddressAction(
  _: CartActionState,
  fd: FormData,
): Promise<CartActionState> {
  const user = await requireUser('/checkout');
  let id: string;
  try {
    const a = await saveAddress(db(), user.userId, {
      name: s(fd, 'name'),
      phone: s(fd, 'phone'),
      line1: s(fd, 'line1'),
      line2: s(fd, 'line2') || null,
      landmark: s(fd, 'landmark') || null,
      city: s(fd, 'city'),
      state: s(fd, 'state'),
      pincode: s(fd, 'pincode'),
      ...pinFromForm(fd),
    });
    id = a.id;
  } catch (e) {
    if (e instanceof z.ZodError)
      return {
        ok: false,
        message: `${t.checkout.errors.invalid} (${e.issues.map((i) => i.path.join('.')).join(', ')})`,
        at: Date.now(),
      };
    return cartError(e);
  }
  revalidatePath('/checkout');
  redirect(`/checkout?address=${id}` as Route);
}
