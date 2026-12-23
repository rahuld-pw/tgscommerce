import { NextResponse } from 'next/server';
import { getProductDetail, sizeSuggestions } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Sizes suggested from the shopper's past orders (D-172). */
export async function GET(
  _: Request,
  { params }: RouteContext<'/api/v1/products/[slug]/size-guide'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const product = await getProductDetail(db(), (await params).slug);
    const suggestions = await sizeSuggestions(db(), user.userId, product.id);
    return NextResponse.json(
      { suggestions },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
