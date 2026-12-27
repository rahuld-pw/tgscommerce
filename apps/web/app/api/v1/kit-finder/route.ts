import { finderClasses, finderResult, finderSchool } from '@gk/core';
import { finderQuerySchema } from '@gk/validators';
import { apiError, handleApiError, parseQuery } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

/** Kit finder (D-187): a school's classes, and with `grade` its lists and kits. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const q = parseQuery(url, finderQuerySchema);
    if (q instanceof Response) return q;
    const school = await finderSchool(db(), q.school);
    if (!school) return apiError(404, 'not_found', 'school not found');
    const { pincode, respond } = await locationAware(url);
    const [classes, result] = await Promise.all([
      finderClasses(db(), school.id),
      q.grade === undefined
        ? null
        : finderResult(db(), { schoolSlug: school.slug, grade: q.grade, pincode }),
    ]);
    const st = storage();
    return respond({
      school: { name: school.name, slug: school.slug, city: school.city },
      classes,
      grade: result?.grade ?? null,
      lists: (result?.lists ?? []).map((l) => ({
        id: l.id,
        title: l.title,
        academicYear: l.academicYear,
        itemCount: l.itemCount,
      })),
      kits: (result?.kits ?? []).map((p) => ({
        ...p,
        imageUrl: p.imageKey ? st.publicUrl(p.imageKey) : null,
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
