import { removeCartItem, updateCartItem } from '@gk/core';
import { cartItemPatchSchema, uuidSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { cartOwner } from '@/server/cart';
import { cartResponse } from '@/server/cart-api';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';

export const dynamic = 'force-dynamic';

async function owned(ctx: RouteContext<'/api/v1/cart/items/[itemId]'>) {
  const { itemId } = await ctx.params;
  if (!uuidSchema.safeParse(itemId).success) return apiError(404, 'not_found');
  const owner = await cartOwner();
  if (!owner) return apiError(404, 'not_found');
  return { itemId, owner };
}

export async function PATCH(req: Request, ctx: RouteContext<'/api/v1/cart/items/[itemId]'>) {
  try {
    const o = await owned(ctx);
    if (o instanceof Response) return o;
    const body = await parseJson(req, cartItemPatchSchema);
    if (body instanceof Response) return body;
    await updateCartItem(db(), o.owner, o.itemId, {
      ...body,
      pincode: (await currentLocation())?.pincode ?? null,
    });
    return await cartResponse(o.owner);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(_req: Request, ctx: RouteContext<'/api/v1/cart/items/[itemId]'>) {
  try {
    const o = await owned(ctx);
    if (o instanceof Response) return o;
    await removeCartItem(db(), o.owner, o.itemId);
    return await cartResponse(o.owner);
  } catch (e) {
    return handleApiError(e);
  }
}
