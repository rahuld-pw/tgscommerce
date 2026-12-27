import { storePage } from '@gk/core';
import { apiError, handleApiError, publicJson } from '@/server/api';
import { db } from '@/server/db';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

/** One store page (D-188). */
export async function GET(_: Request, ctx: RouteContext<'/api/v1/stores/[slug]'>) {
  try {
    const page = await storePage(db(), (await ctx.params).slug);
    if (!page) return apiError(404, 'not_found', 'store not found');
    const st = storage();
    return publicJson(
      {
        ...page,
        inStock: page.inStock.map((p) => ({
          ...p,
          imageUrl: p.imageKey ? st.publicUrl(p.imageKey) : null,
        })),
      },
      60,
    );
  } catch (e) {
    return handleApiError(e);
  }
}
