import { getProductDetail, productRecommendations } from '@gk/core';
import { handleApiError } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** "Frequently bought together", related and similar products for a product or kit (D-109). */
export async function GET(
  req: Request,
  ctx: RouteContext<'/api/v1/products/[slug]/recommendations'>,
) {
  try {
    const { slug } = await ctx.params;
    const { pincode, respond } = await locationAware(new URL(req.url));
    const product = await getProductDetail(db(), slug);
    const recommendations = await productRecommendations(db(), product.id, { pincode });
    return respond({ recommendations, pincode });
  } catch (e) {
    return handleApiError(e);
  }
}
