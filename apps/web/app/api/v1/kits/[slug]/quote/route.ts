import { NextResponse } from 'next/server';
import { quoteKit } from '@gk/core';
import { kitQuoteRequestSchema } from '@gk/validators';
import { handleApiError, parseJson } from '@/server/api';
import { db } from '@/server/db';
import { requestPincode } from '@/server/location';

export const dynamic = 'force-dynamic';

/** Server-side price + availability for a kit with some optional components removed. */
export async function POST(req: Request, ctx: RouteContext<'/api/v1/kits/[slug]/quote'>) {
  try {
    const { slug } = await ctx.params;
    const body = await parseJson(req, kitQuoteRequestSchema);
    if (body instanceof Response) return body;
    const pincode = body.pincode ?? (await requestPincode(new URL(req.url)));
    const quote = await quoteKit(db(), slug, body.deselectedComponentIds, { pincode });
    return NextResponse.json({ quote, pincode });
  } catch (e) {
    return handleApiError(e);
  }
}
