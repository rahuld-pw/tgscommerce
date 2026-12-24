'use server';

import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';
import {
  addToWishlist,
  deleteMyReview,
  DomainError,
  moderateReview,
  removeFromWishlist,
  shareWishlist,
  submitReview,
  unshareWishlist,
} from '@gk/core';
import { t } from '@/lib/i18n';
import { type FormState, int, runAdmin, str } from '@/server/admin-action';
import { currentUser, requireUser } from '@/server/auth';
import { db } from '@/server/db';

/** Shopper wishlists (D-181) and reviews (D-182), plus review moderation. */
const done = (message: string): FormState => ({ ok: true, message, at: Date.now() });
const failed = (e: unknown): FormState => {
  if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
  if (e instanceof ZodError)
    return {
      ok: false,
      message: e.issues[0]?.message ?? 'Please check the form',
      at: Date.now(),
    };
  throw e;
};

/** Heart on the product page: save (optionally for a child) or remove. */
export async function toggleWishlistAction(
  productId: string,
  slug: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await currentUser();
  if (!user) return { ok: false, message: t.wishlist.signIn, at: Date.now() };
  const childId = str(fd, 'childId') ?? null;
  try {
    if (fd.get('op') === 'remove') {
      await removeFromWishlist(db(), user.userId, { productId, childId });
      revalidatePath(`/p/${slug}`);
      revalidatePath('/account/wishlist');
      return done(t.wishlist.removed);
    }
    await addToWishlist(db(), user.userId, { productId, childId });
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/p/${slug}`);
  revalidatePath('/account/wishlist');
  return done(t.wishlist.added);
}

export async function removeWishlistItemAction(itemId: string): Promise<FormState> {
  const user = await requireUser('/account/wishlist');
  try {
    await removeFromWishlist(db(), user.userId, { itemId });
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/account/wishlist');
  return done(t.wishlist.removed);
}

export async function shareWishlistAction(
  childId: string | null,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await requireUser('/account/wishlist');
  try {
    if (fd.get('op') === 'unshare') {
      await unshareWishlist(db(), user.userId, childId);
      revalidatePath('/account/wishlist');
      return done(t.wishlist.unshared);
    }
    await shareWishlist(db(), user.userId, childId);
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/account/wishlist');
  return done(t.wishlist.share);
}

export async function submitReviewAction(
  productId: string,
  slug: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await requireUser(`/p/${slug}`);
  try {
    await submitReview(db(), user.userId, {
      productId,
      rating: int(fd, 'rating') ?? 0,
      title: str(fd, 'title') ?? '',
      body: str(fd, 'body') ?? '',
    });
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/p/${slug}`);
  return done(t.reviews.submitted);
}

export async function deleteReviewAction(reviewId: string, slug: string): Promise<FormState> {
  const user = await requireUser(`/p/${slug}`);
  try {
    await deleteMyReview(db(), user.userId, reviewId);
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/p/${slug}`);
  return done(t.reviews.deleted);
}

export const moderateReviewAction = async (
  reviewId: string,
  decision: 'approve' | 'reject',
  _: FormState,
  fd: FormData,
) =>
  runAdmin(
    async (ctx) => {
      await moderateReview(ctx, { reviewId, decision, reason: str(fd, 'reason') ?? null });
      return decision === 'approve' ? t.reviews.approved : t.reviews.rejected;
    },
    ['/admin/reviews', '/admin', '/p', '/c', '/search'],
  );
