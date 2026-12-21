import { pickupStoresNear } from '@gk/core';
import { pincodeSchema } from '@gk/validators';
import { z } from 'zod';
import { handleApiError, parseQuery, publicJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

const query = z.object({ pincode: pincodeSchema });

/** School stores a shopper at this pincode can collect from (D-118). Cacheable: pincode in URL. */
export async function GET(req: Request) {
  try {
    const q = parseQuery(new URL(req.url), query);
    if (q instanceof Response) return q;
    const stores = await pickupStoresNear(db(), q.pincode);
    return publicJson({ pincode: q.pincode, stores }, 300);
  } catch (e) {
    return handleApiError(e);
  }
}
