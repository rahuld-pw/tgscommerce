import { countDetail, recordCounts } from '@gk/core';
import { countLinesRequestSchema } from '@gk/validators';
import { parseJson } from '@/server/api';
import { badId, countJson, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** Save counted quantities (null clears a line). Only while the count is a draft. */
export async function PUT(req: Request, rc: RouteContext<'/api/v1/staff/counts/[countId]/lines'>) {
  const { countId } = await rc.params;
  if (badId(countId)) return notFoundResponse();
  const body = await parseJson(req, countLinesRequestSchema);
  if (body instanceof Response) return body;
  return fxRoute(async ({ ctx }) => {
    const c = await ctx();
    await recordCounts(c, { countId, lines: body.lines });
    const d = await countDetail(c, countId);
    return { ...d, count: countJson(d.count) };
  });
}
