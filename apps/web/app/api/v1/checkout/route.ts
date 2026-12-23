import { NextResponse } from 'next/server';
import { startCheckout } from '@gk/core';
import { checkoutStartSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { clientInfo } from '@/server/auth';
import { checkoutDeps, creditCheckAllowed } from '@/server/cart';

export const dynamic = 'force-dynamic';

/** Start checkout for the signed-in user's cart. Retries with the same idempotencyKey are safe. */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const body = await parseJson(req, checkoutStartSchema);
    if (body instanceof Response) return body;
    if (body.creditCode && !(await creditCheckAllowed(user.userId)))
      return apiError(429, 'rate_limited', 'too many gift card attempts; try again later');
    const state = await startCheckout(await checkoutDeps(), {
      userId: user.userId,
      addressId: body.addressId ?? null,
      paymentMode: body.paymentMode,
      idempotencyKey: body.idempotencyKey,
      expectedTotalPaise: body.expectedTotalPaise ?? null,
      creditCode: body.creditCode ?? null,
      ip: (await clientInfo()).ip,
    });
    return NextResponse.json(state, {
      status: 201,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
