import { cancelCheckout } from '@gk/core';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { checkoutDeps } from '@/server/cart';

export const dynamic = 'force-dynamic';

export async function POST(
  _req: Request,
  ctx: RouteContext<'/api/v1/checkout/[sessionId]/cancel'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { sessionId } = await ctx.params;
  if (!uuidSchema.safeParse(sessionId).success) return apiError(404, 'not_found');
  try {
    await cancelCheckout(await checkoutDeps(), user.userId, sessionId);
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
