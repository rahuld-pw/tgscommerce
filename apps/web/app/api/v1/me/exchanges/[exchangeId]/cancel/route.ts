import { NextResponse } from 'next/server';
import { cancelMyExchange } from '@gk/core';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Cancel an open size exchange (D-167). */
export async function POST(
  _: Request,
  ctx: RouteContext<'/api/v1/me/exchanges/[exchangeId]/cancel'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { exchangeId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(exchangeId)) return apiError(404, 'not_found');
  try {
    await cancelMyExchange(db(), user.userId, exchangeId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
