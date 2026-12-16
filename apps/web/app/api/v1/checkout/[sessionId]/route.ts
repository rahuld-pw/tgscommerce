import { NextResponse } from 'next/server';
import { getCheckout } from '@gk/core';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { checkoutDeps } from '@/server/cart';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: RouteContext<'/api/v1/checkout/[sessionId]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { sessionId } = await ctx.params;
  if (!uuidSchema.safeParse(sessionId).success) return apiError(404, 'not_found');
  try {
    return NextResponse.json(await getCheckout(await checkoutDeps(), user.userId, sessionId), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
