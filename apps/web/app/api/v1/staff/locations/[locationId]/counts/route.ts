import { listCounts, startCount } from '@gk/core';
import { countStartRequestSchema } from '@gk/validators';
import { parseJson } from '@/server/api';
import { badId, countJson, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

type Rc = RouteContext<'/api/v1/staff/locations/[locationId]/counts'>;

export async function GET(_req: Request, rc: Rc) {
  const { locationId } = await rc.params;
  if (badId(locationId)) return notFoundResponse();
  return fxRoute(async ({ ctx }) => ({
    counts: (await listCounts(await ctx(), locationId)).map(countJson),
  }));
}

/** Start a cycle count (whole location or one category). Returns the new count's id. */
export async function POST(req: Request, rc: Rc) {
  const { locationId } = await rc.params;
  if (badId(locationId)) return notFoundResponse();
  const body = await parseJson(req, countStartRequestSchema);
  if (body instanceof Response) return body;
  return fxRoute(async ({ ctx }) => {
    const r = await startCount(await ctx(), {
      locationId,
      categoryId: body.categoryId ?? null,
      note: body.note ?? null,
    });
    return { countId: r.id };
  });
}
