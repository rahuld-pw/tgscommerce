import { NextResponse } from 'next/server';
import { reorderToCart } from '@gk/core';
import { reorderInputSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Buy it again (D-154): ids and quantities only; the cart re-prices every line. */
export async function POST(req: Request, ctx: RouteContext<'/api/v1/orders/[orderNo]/reorder'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo } = await ctx.params;
  if (!/^GK-\d{6}-\d{5,}$/.test(orderNo)) return apiError(404, 'not_found');
  const body = await parseJson(req, reorderInputSchema);
  if (body instanceof Response) return body;
  try {
    const owner = (await cartOwner({ create: true }))!;
    const r = await reorderToCart(db(), owner, {
      userId: user.userId,
      orderNo,
      pincode: body.pincode,
      prefer: body.prefer,
      forChildName: body.childName ?? null,
    });
    return NextResponse.json(
      { ...r, cartToken: 'guestToken' in owner ? owner.guestToken : null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
