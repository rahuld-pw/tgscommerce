import { NextResponse } from 'next/server';
import { removeFromWishlist } from '@gk/core';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Remove a saved item (D-181). */
export async function DELETE(_req: Request, ctx: RouteContext<'/api/v1/me/wishlist/[itemId]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { itemId } = await ctx.params;
  if (!uuidSchema.safeParse(itemId).success) return apiError(404, 'not_found');
  try {
    await removeFromWishlist(db(), user.userId, { itemId });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
