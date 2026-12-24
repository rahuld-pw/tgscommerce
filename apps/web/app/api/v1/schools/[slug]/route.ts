import { z } from 'zod';
import { getSchoolPage } from '@gk/core';
import { gradeSchema } from '@gk/validators';
import { handleApiError, parseQuery } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

const query = z.object({
  grade: z.coerce.number().pipe(gradeSchema).optional(),
  pincode: z.string().optional(),
});

/** Shop by school and class: kits + booklist for a grade. */
export async function GET(req: Request, ctx: RouteContext<'/api/v1/schools/[slug]'>) {
  await classesReady();
  try {
    const { slug } = await ctx.params;
    const url = new URL(req.url);
    const q = parseQuery(url, query);
    if (q instanceof Response) return q;
    const { pincode, respond } = await locationAware(url);
    return respond({ ...(await getSchoolPage(db(), slug, q.grade ?? null, { pincode })), pincode });
  } catch (e) {
    return handleApiError(e);
  }
}
