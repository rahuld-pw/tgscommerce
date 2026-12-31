import { addToCart } from '@gk/core';
import { cartAddInputSchema } from '@gk/validators';
import { handleApiError, parseJson } from '@/server/api';
import { cartOwner } from '@/server/cart';
import { cartResponse } from '@/server/cart-api';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await parseJson(req, cartAddInputSchema);
    if (body instanceof Response) return body;
    const owner = (await cartOwner({ create: true }))!;
    await addToCart(db(), owner, {
      ...body,
      pincode: (await currentLocation())?.pincode ?? null,
    });
    return await cartResponse(owner, null, 201);
  } catch (e) {
    return handleApiError(e);
  }
}
