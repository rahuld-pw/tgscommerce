import 'server-only';
import { NextResponse } from 'next/server';
import { type CartOwner, viewCart } from '@gk/core';
import { currentUser } from './auth';
import { cartDto } from './cart-view';
import { db } from './db';
import { currentLocation } from './location';

/** The cart response every cart endpoint returns (never cached). */
export async function cartResponse(owner: CartOwner, pincode?: string | null, status = 200) {
  const user = await currentUser();
  const loc = pincode ? null : await currentLocation();
  const view = await viewCart(db(), owner, {
    pincode: pincode ?? loc?.pincode ?? null,
    userId: user?.userId ?? null,
  });
  return NextResponse.json(
    { cart: cartDto(view), cartToken: 'guestToken' in owner ? owner.guestToken : null },
    { status, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
