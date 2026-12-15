import { NextResponse } from 'next/server';
import { quoteCart } from '@gk/core';
import { rateLimit } from '@gk/db';
import { quoteRequestSchema } from '@gk/validators';
import { t } from '@/lib/i18n';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { clientInfo, currentUser } from '@/server/auth';
import { db } from '@/server/db';
import { cartQuoteView } from '@/server/pricing-view';

export const dynamic = 'force-dynamic';

/** Coupon checks are rate limited per user (or IP when signed out): 20 per 10 minutes (SPEC §13). */
const COUPON_LIMIT = 20;
const COUPON_WINDOW_S = 600;

/**
 * Server-side price of a set of lines at this moment, optionally with a coupon. Clients send SKU
 * ids, quantities and kit choices only; every amount comes from the server.
 */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, quoteRequestSchema);
    if (body instanceof Response) return body;
    const user = await currentUser();
    if (body.couponCode) {
      const who = user ? `u:${user.userId}` : `ip:${(await clientInfo()).ip ?? 'unknown'}`;
      const rl = await rateLimit(db(), `coupon:${who}`, COUPON_LIMIT, COUPON_WINDOW_S);
      if (!rl.allowed)
        return apiError(429, 'rate_limited', t.pricing.tooManyAttempts, {
          'Retry-After': String(rl.retryAfter),
        });
    }
    const quote = await quoteCart(db(), {
      lines: body.lines,
      couponCode: body.couponCode ?? null,
      userId: user?.userId ?? null,
    });
    return NextResponse.json(
      { quote: cartQuoteView(quote) },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
