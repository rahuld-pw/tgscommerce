import { searchSuggestions } from '@gk/core';
import { searchSuggestQuerySchema } from '@gk/validators';
import { handleApiError, parseQuery } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

/** Instant search for the header box and the app (D-187); not logged, only full searches are. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const q = parseQuery(url, searchSuggestQuerySchema);
    if (q instanceof Response) return q;
    const { pincode, respond } = await locationAware(url);
    const s = await searchSuggestions(db(), q.q ?? '', { pincode });
    const st = storage();
    return respond({
      ...s,
      products: s.products.map((p) => ({
        ...p,
        imageUrl: p.imageKey ? st.publicUrl(p.imageKey) : null,
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
