import { countDetail, submitCount } from '@gk/core';
import { badId, countJson, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** Submit a draft count for the manager's approval. */
export async function POST(
  _req: Request,
  rc: RouteContext<'/api/v1/staff/counts/[countId]/submit'>,
) {
  const { countId } = await rc.params;
  if (badId(countId)) return notFoundResponse();
  return fxRoute(async ({ ctx }) => {
    const c = await ctx();
    await submitCount(c, countId);
    const d = await countDetail(c, countId);
    return { ...d, count: countJson(d.count) };
  });
}
