import { NextResponse } from 'next/server';
import { cancelStockAlert } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Stop waiting for an item (D-168). */
export async function DELETE(_: Request, ctx: RouteContext<'/api/v1/me/stock-alerts/[alertId]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    await cancelStockAlert(db(), user.userId, (await ctx.params).alertId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
