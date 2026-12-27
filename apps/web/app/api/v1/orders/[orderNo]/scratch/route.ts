import { NextResponse } from 'next/server';
import { revealScratch, scratchStatus } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Does this order have a scratch card, and its prize once scratched (D-187). */
export async function GET(_: Request, ctx: RouteContext<'/api/v1/orders/[orderNo]/scratch'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const { orderNo } = await ctx.params;
    return NextResponse.json(await scratchStatus(db(), user.userId, orderNo), {
      headers: NO_STORE,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Scratch: the server picks the prize and makes the coupon. */
export async function POST(_: Request, ctx: RouteContext<'/api/v1/orders/[orderNo]/scratch'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const { orderNo } = await ctx.params;
    return NextResponse.json(
      { prize: await revealScratch(db(), user.userId, orderNo) },
      { headers: NO_STORE },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
