import { NextResponse } from 'next/server';
import { exchangeOptions, requestExchange } from '@gk/core';
import { exchangeRequestSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/v1/orders/[orderNo]/exchanges'>;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Sizes I can still exchange on this order, and my exchanges (D-167). */
export async function GET(_: Request, ctx: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  try {
    const plan = await exchangeOptions(db(), user.userId, orderNo, { pepper: env().CODE_PEPPER });
    return NextResponse.json({ plan }, { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Ask for another size: ids and a quantity only; the server prices the difference. */
export async function POST(req: Request, ctx: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  const body = await parseJson(req, exchangeRequestSchema);
  if (body instanceof Response) return body;
  try {
    const r = await requestExchange(db(), user.userId, { orderNo, ...body });
    return NextResponse.json(r, { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}
