import { getProductDetail, resolveAvailability } from '@gk/core';
import { handleApiError } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Product detail with per-SKU fulfilment options for the shopper's pincode. */
export async function GET(req: Request, ctx: RouteContext<'/api/v1/products/[slug]'>) {
  try {
    const { slug } = await ctx.params;
    const url = new URL(req.url);
    const { pincode, respond } = await locationAware(url);
    const product = await getProductDetail(db(), slug);
    const availability = pincode
      ? await resolveAvailability(
          db(),
          product.skus.map((s) => ({ skuId: s.id })),
          pincode,
        )
      : null;
    return respond({ product, availability, pincode });
  } catch (e) {
    return handleApiError(e);
  }
}
