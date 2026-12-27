'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  addBooklistToCart,
  bookDeliverySlot,
  bookPickupSlot,
  cancelPreorder,
  createPreorder,
  DomainError,
  redeemPoints,
  reorderToCart,
  removeChild,
  saveChild,
  updateCartItem,
} from '@gk/core';
import { logger } from '@gk/logger';
import { format, t } from '@/lib/i18n';
import { cartOwner } from '@/server/cart';
import { currentUser, requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { formatInr } from '@/lib/catalog-format';
import { sendSoon } from '@/server/services';

export type GrowthState = { ok: boolean; message: string; at: number } | null;

const G = t.growth;
const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' ? v.trim() : '';
};
const ok = (message: string): GrowthState => ({ ok: true, message, at: Date.now() });

function fail(e: unknown): GrowthState {
  if (e instanceof DomainError) {
    const known = t.cart.errors as Record<string, string>;
    return { ok: false, message: known[e.code] ?? e.message, at: Date.now() };
  }
  logger.error({ err: e }, 'growth action failed');
  return { ok: false, message: t.cart.errors.generic, at: Date.now() };
}

// ---------------------------------------------------------------- buy again (D-154)

/** Put a past order back in the cart; for a sibling, their name goes on name labels. */
export async function reorderAction(
  orderNo: string,
  _: GrowthState,
  fd: FormData,
): Promise<GrowthState> {
  try {
    const user = await requireUser(`/orders/${orderNo}`);
    const loc = await currentLocation();
    if (!loc) return { ok: false, message: G.booklists.chooseLocation, at: Date.now() };
    const owner = (await cartOwner({ create: true }))!;
    const r = await reorderToCart(db(), owner, {
      userId: user.userId,
      orderNo,
      pincode: loc.pincode,
      prefer: await shopMode(),
      forChildName: s(fd, 'childName') || null,
    });
    revalidatePath('/', 'layout');
    const msg = format(G.reorder.added, { n: r.added });
    return ok(
      r.missing.length
        ? `${msg} ${format(G.reorder.missing, { names: r.missing.join(', ') })}`
        : msg,
    );
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- booklists

/** Add the ticked lines of a booklist to the cart (pickup first where the shopper shops so). */
export async function addBooklistAction(
  booklistId: string,
  _: GrowthState,
  fd: FormData,
): Promise<GrowthState> {
  try {
    const loc = await currentLocation();
    if (!loc) return { ok: false, message: G.booklists.chooseLocation, at: Date.now() };
    const owner = (await cartOwner({ create: true }))!;
    const user = await currentUser();
    const skuIds = fd.getAll('skuId').filter((v): v is string => typeof v === 'string');
    const r = await addBooklistToCart(db(), owner, {
      booklistId,
      skuIds,
      pincode: loc.pincode,
      prefer: await shopMode(),
      personalisation: s(fd, 'personalisation') || null,
      preorderId: s(fd, 'preorderId') || null,
      userId: user?.userId ?? null,
    });
    revalidatePath('/', 'layout');
    const msg = format(G.booklists.added, { n: r.added });
    return ok(
      r.missing.length ? `${msg} ${format(G.booklists.missing, { n: r.missing.length })}` : msg,
    );
  } catch (e) {
    return fail(e);
  }
}

/**
 * One tap from a shared class list (D-169): put every required item in the cart, then open
 * the cart. Lines not in stock nearby are left out (the cart page says what was added).
 */
export async function fillSharedListAction(
  booklistId: string,
  _: GrowthState,
): Promise<GrowthState> {
  try {
    const loc = await currentLocation();
    if (!loc) return { ok: false, message: G.booklists.sharedPincode, at: Date.now() };
    const owner = (await cartOwner({ create: true }))!;
    const user = await currentUser();
    const r = await addBooklistToCart(db(), owner, {
      booklistId,
      pincode: loc.pincode,
      prefer: await shopMode(),
      userId: user?.userId ?? null,
    });
    if (!r.added)
      return {
        ok: false,
        message: format(G.booklists.missing, { n: r.missing.length }),
        at: Date.now(),
      };
    revalidatePath('/', 'layout');
  } catch (e) {
    return fail(e);
  }
  redirect('/cart');
}

export async function preorderAction(
  booklistId: string,
  _: GrowthState,
  fd: FormData,
): Promise<GrowthState> {
  const user = await requireUser(`/booklists/${booklistId}`);
  try {
    const skuIds = fd.getAll('skuId').filter((v): v is string => typeof v === 'string');
    await createPreorder(db(), user.userId, {
      booklistId,
      skuIds: skuIds.length ? skuIds : null,
      studentId: s(fd, 'studentId') || null,
    });
    sendSoon();
    revalidatePath('/account/preorders');
    return ok(G.booklists.preorderDone);
  } catch (e) {
    return fail(e);
  }
}

export async function cancelPreorderAction(id: string, _: GrowthState): Promise<GrowthState> {
  const user = await requireUser('/account/preorders');
  try {
    await cancelPreorder(db(), user.userId, id);
    revalidatePath('/account/preorders');
    return ok(G.preorders.cancelled);
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- children

export async function saveChildAction(_: GrowthState, fd: FormData): Promise<GrowthState> {
  const user = await requireUser('/account/children');
  try {
    const grade = s(fd, 'grade');
    await saveChild(db(), user.userId, {
      id: s(fd, 'id') || null,
      name: s(fd, 'name'),
      schoolId: s(fd, 'schoolId') || null,
      grade: grade === '' ? null : Number(grade),
      section: s(fd, 'section') || null,
      birthDate: s(fd, 'birthDate') || null,
    });
    revalidatePath('/account', 'layout');
    return ok(G.children.saved);
  } catch (e) {
    return fail(e);
  }
}

export async function removeChildAction(id: string, _: GrowthState): Promise<GrowthState> {
  const user = await requireUser('/account/children');
  try {
    await removeChild(db(), user.userId, id);
    revalidatePath('/account', 'layout');
    return ok(G.children.removed);
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- rewards

export async function redeemPointsAction(_: GrowthState, fd: FormData): Promise<GrowthState> {
  const user = await requireUser('/account/rewards');
  try {
    const r = await redeemPoints(db(), user.userId, Number(s(fd, 'points')));
    revalidatePath('/account/rewards');
    return ok(format(G.rewards.redeemed, { code: r.code, amount: formatInr(r.valuePaise) }));
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- pickup slots and labels

export async function bookSlotAction(
  shipmentId: string,
  orderNo: string,
  _: GrowthState,
  fd: FormData,
): Promise<GrowthState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    await bookPickupSlot(db(), user.userId, shipmentId, s(fd, 'startsAt'));
    revalidatePath(`/orders/${orderNo}`);
    return ok(G.slots.saved);
  } catch (e) {
    return fail(e);
  }
}

/** Book a delivery window for an own-delivery shipment (D-165). */
export async function bookDeliverySlotAction(
  shipmentId: string,
  orderNo: string,
  _: GrowthState,
  fd: FormData,
): Promise<GrowthState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    await bookDeliverySlot(db(), user.userId, shipmentId, s(fd, 'startsAt'));
    revalidatePath(`/orders/${orderNo}`);
    return ok(t.deliverySlots.bookedSaved);
  } catch (e) {
    return fail(e);
  }
}

export async function savePersonalisationAction(
  lineId: string,
  _: GrowthState,
  fd: FormData,
): Promise<GrowthState> {
  try {
    const owner = await cartOwner();
    if (!owner) return { ok: false, message: t.cart.errors.generic, at: Date.now() };
    await updateCartItem(db(), owner, lineId, {
      personalisation: s(fd, 'personalisation') || null,
    });
    revalidatePath('/cart');
    revalidatePath('/checkout');
    return ok(G.personalise.saved);
  } catch (e) {
    return fail(e);
  }
}
