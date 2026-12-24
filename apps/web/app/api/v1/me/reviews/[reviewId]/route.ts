import { NextResponse } from 'next/server';
import { deleteMyReview } from '@gk/core';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Delete my review (D-182). */
export async function DELETE(_req: Request, ctx: RouteContext<'/api/v1/me/reviews/[reviewId]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { reviewId } = await ctx.params;
  if (!uuidSchema.safeParse(reviewId).success) return apiError(404, 'not_found');
  try {
    await deleteMyReview(db(), user.userId, reviewId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
