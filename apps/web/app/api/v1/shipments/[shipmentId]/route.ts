import { shipmentDetail } from '@gk/core';
import { badId, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** One shipment for its store's staff, its agent and admins (404 for anyone else). */
export async function GET(_req: Request, rc: RouteContext<'/api/v1/shipments/[shipmentId]'>) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  return fxRoute(async ({ ctx, user }) => ({
    shipment: await shipmentDetail(
      (await ctx()).db,
      { userId: user.userId, roles: user.roles },
      shipmentId,
    ),
  }));
}
