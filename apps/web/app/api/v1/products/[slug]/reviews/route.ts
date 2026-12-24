import { NextResponse } from 'next/server';
import { getProductDetail, productReviews, reviewEligibility, submitReview } from '@gk/core';
import { reviewBodySchema, reviewsQuerySchema } from '@gk/validators';
import { handleApiError, parseJson, parseQuery, requireApiUser } from '@/server/api';
import { currentUser } from '@/server/auth';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Approved reviews, the rating summary and my own review / eligibility (D-182). */
export async function GET(req: Request, ctx: RouteContext<'/api/v1/products/[slug]/reviews'>) {
  const q = parseQuery(new URL(req.url), reviewsQuerySchema);
  if (q instanceof Response) return q;
  try {
    const { slug } = await ctx.params;
    const [product, user] = await Promise.all([getProductDetail(db(), slug), currentUser()]);
    const [list, me] = await Promise.all([
      productReviews(db(), product.id, { sort: q.sort, page: q.page }),
      reviewEligibility(db(), user?.userId ?? null, product.id),
    ]);
    return NextResponse.json({ ...list, me }, { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Write or change my review; it waits for moderation. */
export async function POST(req: Request, ctx: RouteContext<'/api/v1/products/[slug]/reviews'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, reviewBodySchema);
  if (body instanceof Response) return body;
  try {
    const { slug } = await ctx.params;
    const product = await getProductDetail(db(), slug);
    return NextResponse.json(
      await submitReview(db(), user.userId, { productId: product.id, ...body }),
      { headers: NO_STORE },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
