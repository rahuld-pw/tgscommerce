import { NextResponse } from 'next/server';
import { addToWishlist, myWishlist } from '@gk/core';
import { wishlistAddSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** My saved items, one list per child (D-181). */
export async function GET(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const pin = new URL(req.url).searchParams.get('pincode');
  try {
    const groups = await myWishlist(db(), user.userId, {
      pincode: pin && /^[1-9]\d{5}$/.test(pin) ? pin : null,
    });
    return NextResponse.json({ groups }, { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Save a product (again for the same list does nothing). */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, wishlistAddSchema);
  if (body instanceof Response) return body;
  try {
    return NextResponse.json(await addToWishlist(db(), user.userId, body), { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}
