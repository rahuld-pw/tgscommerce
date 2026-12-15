import { setCartOptions } from '@gk/core';
import { cartOptionsSchema, pincodeSchema } from '@gk/validators';
import { t } from '@/lib/i18n';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { cartOwner, couponCheckAllowed } from '@/server/cart';
import { cartResponse } from '@/server/cart-api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const pin = new URL(req.url).searchParams.get('pincode');
    if (pin && !pincodeSchema.safeParse(pin).success) return apiError(422, 'invalid_pincode');
    const owner = await cartOwner({ create: true });
    return await cartResponse(owner!, pin);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await parseJson(req, cartOptionsSchema);
    if (body instanceof Response) return body;
    const owner = (await cartOwner({ create: true }))!;
    if (body.couponCode && !(await couponCheckAllowed(owner)))
      return apiError(429, 'rate_limited', t.pricing.tooManyAttempts);
    const cart = await setCartOptions(db(), owner, body);
    return await cartResponse(owner, cart.pincode);
  } catch (e) {
    return handleApiError(e);
  }
}
