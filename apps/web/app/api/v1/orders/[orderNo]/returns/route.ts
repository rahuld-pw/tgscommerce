import { NextResponse } from 'next/server';
import { requestReturn } from '@gk/core';
import { returnRequestSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { fulfilmentActor, fulfilmentDeps } from '@/server/fulfilment';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: RouteContext<'/api/v1/orders/[orderNo]/returns'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  const body = await parseJson(req, returnRequestSchema);
  if (body instanceof Response) return body;
  try {
    const r = await requestReturn(await fulfilmentDeps(), await fulfilmentActor(user), {
      orderNo,
      lines: body.lines,
      note: body.note ?? null,
    });
    return NextResponse.json(r, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
