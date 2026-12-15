import { NextResponse } from 'next/server';
import { getMyOrder } from '@gk/core';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: RouteContext<'/api/v1/orders/[orderNo]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  try {
    const order = await getMyOrder(db(), user.userId, orderNo, env().CODE_PEPPER);
    return NextResponse.json({ order }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
