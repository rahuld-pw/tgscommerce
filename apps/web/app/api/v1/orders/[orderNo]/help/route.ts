import { NextResponse } from 'next/server';
import { myHelpRequests, openHelpRequest } from '@gk/core';
import { helpOpenSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/v1/orders/[orderNo]/help'>;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** My help requests on this order (D-174). */
export async function GET(_: Request, ctx: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  try {
    const requests = await myHelpRequests(db(), user.userId, orderNo);
    return NextResponse.json({ requests }, { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Ask the store for help. */
export async function POST(req: Request, ctx: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  const body = await parseJson(req, helpOpenSchema);
  if (body instanceof Response) return body;
  try {
    const r = await openHelpRequest(db(), user.userId, { orderNo, ...body });
    return NextResponse.json(r, { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}
