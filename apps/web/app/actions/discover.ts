'use server';

import { revalidatePath } from 'next/cache';
import {
  addBooklistToCart,
  DomainError,
  listProducts,
  type PrizeView,
  type ProductCard,
  revealScratch,
  spinStatus,
  spinWheel,
} from '@gk/core';
import { z } from 'zod';
import { format, t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { storage } from '@/server/services';

export type ShelfCard = ProductCard & { imageUrl: string | null };

const ids = z.array(z.string().uuid()).max(12);

/** Cards for products the browser remembers (recently viewed), with today's server prices (D-187). */
export async function shelfCardsAction(raw: string[]): Promise<ShelfCard[]> {
  const parsed = ids.safeParse(raw);
  if (!parsed.success || !parsed.data.length) return [];
  const loc = await currentLocation();
  const r = await listProducts(
    db(),
    { ids: parsed.data, pageSize: parsed.data.length },
    { pincode: loc?.pincode ?? null },
  );
  const s = storage();
  return r.items.map((p) => ({ ...p, imageUrl: p.imageKey ? s.publicUrl(p.imageKey) : null }));
}

export type FinderState = { ok: boolean; message: string; at: number } | null;

/** Kit finder "Add all required items": the list's required lines, priced and checked by the server. */
export async function finderAddAction(booklistId: string, _: FinderState): Promise<FinderState> {
  const F = t.discover.finder;
  try {
    const loc = await currentLocation();
    if (!loc) return { ok: false, message: F.needLocation, at: Date.now() };
    const owner = (await cartOwner({ create: true }))!;
    const user = await currentUser();
    const r = await addBooklistToCart(db(), owner, {
      booklistId,
      pincode: loc.pincode,
      prefer: await shopMode(),
      userId: user?.userId ?? null,
    });
    revalidatePath('/', 'layout');
    const msg = format(F.added, { n: r.added });
    return {
      ok: r.added > 0,
      message: r.missing.length
        ? `${msg} ${format(t.growth.booklists.missing, { n: r.missing.length })}`
        : msg,
      at: Date.now(),
    };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof DomainError ? e.message : t.common.error,
      at: Date.now(),
    };
  }
}

// ---------------------------------------------------------------- prizes (D-187)

export type PrizeResult =
  { ok: true; prize: PrizeView; index?: number } | { ok: false; message: string };

const prizeError = (e: unknown): PrizeResult => ({
  ok: false,
  message: e instanceof DomainError && e.status < 500 ? t.discover.prizes.already : t.common.error,
});

export async function revealScratchAction(orderNo: string): Promise<PrizeResult> {
  const user = await currentUser();
  if (!user) return { ok: false, message: t.discover.prizes.spinLogin };
  try {
    return { ok: true, prize: await revealScratch(db(), user.userId, orderNo) };
  } catch (e) {
    return prizeError(e);
  }
}

export async function spinStatusAction(): Promise<{
  enabled: boolean;
  signedIn: boolean;
  segments: string[];
  played: PrizeView | null;
}> {
  const user = await currentUser();
  const s = await spinStatus(db(), user?.userId ?? null);
  return { ...s, signedIn: !!user };
}

export async function spinAction(): Promise<PrizeResult> {
  const user = await currentUser();
  if (!user) return { ok: false, message: t.discover.prizes.spinLogin };
  try {
    const r = await spinWheel(db(), user.userId);
    return { ok: true, prize: r.prize, index: r.index };
  } catch (e) {
    return prizeError(e);
  }
}
