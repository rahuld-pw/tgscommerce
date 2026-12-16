import { locationStock } from '@gk/core';
import { stockQuerySchema } from '@gk/validators';
import { parseQuery } from '@/server/api';
import { badId, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** Stock lookup at one location (search by SKU code, barcode text or name). */
export async function GET(
  req: Request,
  rc: RouteContext<'/api/v1/staff/locations/[locationId]/stock'>,
) {
  const { locationId } = await rc.params;
  if (badId(locationId)) return notFoundResponse();
  const q = parseQuery(new URL(req.url), stockQuerySchema);
  if (q instanceof Response) return q;
  return fxRoute(async ({ ctx }) =>
    locationStock(await ctx(), locationId, { q: q.q, low: !!q.low, page: q.page, pageSize: 50 }),
  );
}
