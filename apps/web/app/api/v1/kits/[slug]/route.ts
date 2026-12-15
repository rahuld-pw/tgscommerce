import { getKitDetail, resolveAvailability } from '@gk/core';
import { handleApiError } from '@/server/api';
import { locationAware } from '@/server/catalog-api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: RouteContext<'/api/v1/kits/[slug]'>) {
  try {
    const { slug } = await ctx.params;
    const { pincode, respond } = await locationAware(new URL(req.url));
    const kit = await getKitDetail(db(), slug);
    const availability = pincode
      ? await resolveAvailability(db(), [{ skuId: kit.kit.skuId }], pincode)
      : null;
    return respond({ kit, availability, pincode });
  } catch (e) {
    return handleApiError(e);
  }
}
