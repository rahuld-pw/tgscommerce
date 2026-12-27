import { dealOfTheDay } from '@gk/core';
import { handleApiError } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

/** Today's deal (D-187), or `{deal: null}`. */
export async function GET(req: Request) {
  try {
    const { pincode, respond } = await locationAware(new URL(req.url));
    const d = await dealOfTheDay(db(), { pincode });
    const st = storage();
    return respond({
      deal: d
        ? {
            endsAt: d.endsAt,
            product: {
              ...d.product,
              imageUrl: d.product.imageKey ? st.publicUrl(d.product.imageKey) : null,
            },
          }
        : null,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
