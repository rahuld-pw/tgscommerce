import { NextResponse } from 'next/server';
import { quickAddToCart, quickRemoveFromCart } from '@gk/core';
import { cartQuickInputSchema } from '@gk/validators';
import { handleApiError, parseJson } from '@/server/api';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';

export const dynamic = 'force-dynamic';

/**
 * "+" / "−" on a product card (D-110). The client sends a SKU id only; the server chooses
 * delivery or pickup, re-checks availability and returns the cart's quantity per SKU.
 */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, cartQuickInputSchema);
    if (body instanceof Response) return body;
    const owner = (await cartOwner({ create: true }))!;
    const quantities =
      body.op === 'remove'
        ? await quickRemoveFromCart(db(), owner, body.skuId)
        : await quickAddToCart(db(), owner, {
            skuId: body.skuId,
            pincode: body.pincode ?? (await currentLocation())?.pincode ?? null,
            prefer: body.prefer ?? (await shopMode()),
          });
    return NextResponse.json(
      { quantities, cartToken: 'guestToken' in owner ? owner.guestToken : null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
