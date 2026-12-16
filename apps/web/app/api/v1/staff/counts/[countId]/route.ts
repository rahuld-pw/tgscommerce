import { countDetail } from '@gk/core';
import { badId, countJson, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, rc: RouteContext<'/api/v1/staff/counts/[countId]'>) {
  const { countId } = await rc.params;
  if (badId(countId)) return notFoundResponse();
  return fxRoute(async ({ ctx }) => {
    const d = await countDetail(await ctx(), countId);
    return { ...d, count: countJson(d.count) };
  });
}
