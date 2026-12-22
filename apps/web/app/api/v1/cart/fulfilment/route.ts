import { switchCartFulfilment } from '@gk/core';
import { cartFulfilmentInputSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { cartOwner } from '@/server/cart';
import { cartResponse } from '@/server/cart-api';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';

export const dynamic = 'force-dynamic';

/** Move the whole cart to store pickup or home delivery where possible (D-125). */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, cartFulfilmentInputSchema);
    if (body instanceof Response) return body;
    const owner = (await cartOwner({ create: true }))!;
    const pincode = body.pincode ?? (await currentLocation())?.pincode;
    if (!pincode) return apiError(422, 'choose_location');
    await switchCartFulfilment(db(), owner, { to: body.to, pincode });
    return await cartResponse(owner, pincode);
  } catch (e) {
    return handleApiError(e);
  }
}
