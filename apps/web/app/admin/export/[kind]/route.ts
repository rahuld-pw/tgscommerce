import { assertCan, CSV_EXPORTERS, csvKinds, csvTemplate } from '@gk/core';
import { apiError, handleApiError } from '@/server/api';
import { currentUser } from '@/server/auth';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** CSV download for admins (catalogue reads; RLS-equivalent check done here). */
export async function GET(req: Request, ctx: RouteContext<'/admin/export/[kind]'>) {
  try {
    const user = await currentUser();
    if (!user) return apiError(401, 'unauthenticated');
    assertCan(user, 'catalog.read');
    const kind = csvKinds.safeParse((await ctx.params).kind);
    if (!kind.success) return apiError(404, 'not_found');
    // ?template=1: the headings only, to fill in (D-196).
    const template = new URL(req.url).searchParams.get('template') === '1';
    const csv = template ? csvTemplate(kind.data) : await CSV_EXPORTERS[kind.data](db());
    const date = template ? 'template' : new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="penpencil-${kind.data}-${date}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
