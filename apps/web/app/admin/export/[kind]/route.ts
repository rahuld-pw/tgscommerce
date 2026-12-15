import { assertCan, CSV_EXPORTERS, csvKinds } from '@gk/core';
import { apiError, handleApiError } from '@/server/api';
import { currentUser } from '@/server/auth';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** CSV download for admins (catalogue reads; RLS-equivalent check done here). */
export async function GET(_req: Request, ctx: RouteContext<'/admin/export/[kind]'>) {
  try {
    const user = await currentUser();
    if (!user) return apiError(401, 'unauthenticated');
    assertCan(user, 'catalog.read');
    const kind = csvKinds.safeParse((await ctx.params).kind);
    if (!kind.success) return apiError(404, 'not_found');
    const csv = await CSV_EXPORTERS[kind.data](db());
    const date = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="gurukulam-${kind.data}-${date}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
