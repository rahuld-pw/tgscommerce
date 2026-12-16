import { type ShipmentStatus, storeQueue } from '@gk/core';
import { shipmentStatusSchema, staffQueueQuerySchema } from '@gk/validators';
import { parseQuery } from '@/server/api';
import { badId, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** The location's order queue: `status` = open (default) | all | a shipment status. */
export async function GET(
  req: Request,
  rc: RouteContext<'/api/v1/staff/locations/[locationId]/shipments'>,
) {
  const { locationId } = await rc.params;
  if (badId(locationId)) return notFoundResponse();
  const q = parseQuery(new URL(req.url), staffQueueQuerySchema);
  if (q instanceof Response) return q;
  const status: ShipmentStatus | 'open' | 'all' =
    q.status === 'all'
      ? 'all'
      : shipmentStatusSchema.safeParse(q.status).success
        ? (q.status as ShipmentStatus)
        : 'open';
  return fxRoute(async ({ ctx, user }) => {
    const c = await ctx();
    return {
      shipments: await storeQueue(c.db, { userId: user.userId, roles: user.roles }, locationId, {
        status,
        q: q.q ?? null,
      }),
    };
  });
}
