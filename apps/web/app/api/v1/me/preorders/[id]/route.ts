import { cancelPreorder } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Cancel an open or notified pre-order. */
export async function DELETE(_: Request, { params }: RouteContext<'/api/v1/me/preorders/[id]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    await cancelPreorder(db(), user.userId, (await params).id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
