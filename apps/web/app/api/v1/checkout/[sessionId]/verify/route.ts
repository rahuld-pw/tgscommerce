import { NextResponse } from 'next/server';
import { verifyCheckoutCallback } from '@gk/core';
import { checkoutVerifySchema, uuidSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { checkoutDeps } from '@/server/cart';
import { sendSoon } from '@/server/services';

export const dynamic = 'force-dynamic';

/** The app posts Razorpay's success callback here; the signature is checked on the server. */
export async function POST(req: Request, ctx: RouteContext<'/api/v1/checkout/[sessionId]/verify'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { sessionId } = await ctx.params;
  if (!uuidSchema.safeParse(sessionId).success) return apiError(404, 'not_found');
  try {
    const body = await parseJson(req, checkoutVerifySchema);
    if (body instanceof Response) return body;
    const r = await verifyCheckoutCallback(await checkoutDeps(), user.userId, {
      sessionId,
      ...body,
    });
    sendSoon();
    return NextResponse.json(r, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
