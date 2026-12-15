import { resolveLocationFromPincode } from '@gk/core';
import { apiError, handleApiError, publicJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: RouteContext<'/api/v1/pincodes/[pincode]'>) {
  try {
    const { pincode } = await ctx.params;
    if (!/^[1-9]\d{5}$/.test(pincode)) return apiError(422, 'invalid_pincode');
    const info = await resolveLocationFromPincode(db(), pincode);
    if (!info) return apiError(404, 'unknown_pincode', 'We do not know this pincode yet');
    return publicJson({ pincode: info }, 3600);
  } catch (e) {
    return handleApiError(e);
  }
}
