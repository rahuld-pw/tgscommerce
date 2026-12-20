import { NextResponse } from 'next/server';
import { cartQuantities } from '@gk/core';
import { handleApiError } from '@/server/api';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Units in the cart per SKU, for the steppers on product cards (D-110). */
export async function GET() {
  try {
    const owner = await cartOwner();
    const quantities = owner ? await cartQuantities(db(), owner) : {};
    return NextResponse.json(
      { quantities, cartToken: owner && 'guestToken' in owner ? owner.guestToken : null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
