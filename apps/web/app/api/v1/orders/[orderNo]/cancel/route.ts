import { NextResponse } from 'next/server';
import { cancelOrder, getMyOrder } from '@gk/core';
import { orderCancelRequestSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { fulfilmentActor, fulfilmentDeps } from '@/server/fulfilment';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: RouteContext<'/api/v1/orders/[orderNo]/cancel'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  const body = await parseJson(req, orderCancelRequestSchema);
  if (body instanceof Response) return body;
  try {
    await cancelOrder(await fulfilmentDeps(), await fulfilmentActor(user), {
      orderNo,
      reason: body.reason,
    });
    const order = await getMyOrder(db(), user.userId, orderNo, env().CODE_PEPPER);
    return NextResponse.json({ order }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
