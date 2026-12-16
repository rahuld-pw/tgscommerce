import { NextResponse } from 'next/server';
import { startCheckout } from '@gk/core';
import { checkoutStartSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { clientInfo } from '@/server/auth';
import { checkoutDeps } from '@/server/cart';

export const dynamic = 'force-dynamic';

/** Start checkout for the signed-in user's cart. Retries with the same idempotencyKey are safe. */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const body = await parseJson(req, checkoutStartSchema);
    if (body instanceof Response) return body;
    const state = await startCheckout(await checkoutDeps(), {
      userId: user.userId,
      addressId: body.addressId ?? null,
      paymentMode: body.paymentMode,
      idempotencyKey: body.idempotencyKey,
      expectedTotalPaise: body.expectedTotalPaise ?? null,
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
