import { NextResponse } from 'next/server';
import { addBooklistToCart } from '@gk/core';
import { booklistCartInputSchema } from '@gk/validators';
import { handleApiError, parseJson } from '@/server/api';
import { currentUser } from '@/server/auth';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Add the chosen lines of a list to the cart; the server prices and checks every line. */
export async function POST(req: Request, { params }: RouteContext<'/api/v1/booklists/[id]/cart'>) {
  const { id } = await params;
  try {
    const body = await parseJson(req, booklistCartInputSchema);
    if (body instanceof Response) return body;
    const owner = (await cartOwner({ create: true }))!;
    const user = await currentUser();
    const r = await addBooklistToCart(db(), owner, {
      booklistId: id,
      skuIds: body.skuIds?.length ? body.skuIds : null,
      pincode: body.pincode,
      prefer: body.prefer,
      personalisation: body.personalisation ?? null,
      preorderId: body.preorderId ?? null,
      userId: user?.userId ?? null,
    });
    return NextResponse.json(
      { ...r, cartToken: 'guestToken' in owner ? owner.guestToken : null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
