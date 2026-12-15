import { listProducts } from '@gk/core';
import { productListQuerySchema } from '@gk/validators';
import { handleApiError, parseQuery } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Catalogue listing + search. With a pincode, only products that can reach it (SPEC §4). */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const q = parseQuery(url, productListQuerySchema);
    if (q instanceof Response) return q;
    const { pincode, respond } = await locationAware(url);
    const result = await listProducts(
      db(),
      {
        q: q.q,
        categorySlug: q.category,
        schoolSlug: q.school,
        grade: q.grade,
        minPricePaise: q.minPrice,
        maxPricePaise: q.maxPrice,
        mode: q.mode,
        type: q.type,
        sort: q.sort,
        page: q.page,
        pageSize: q.pageSize,
      },
      { pincode },
    );
    return respond({ ...result, pincode });
  } catch (e) {
    return handleApiError(e);
  }
}
