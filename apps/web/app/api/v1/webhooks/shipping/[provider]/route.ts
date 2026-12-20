import { NextResponse } from 'next/server';
import { handleShippingWebhook } from '@gk/core';
import { logger } from '@gk/logger';
import { fulfilmentDeps } from '@/server/fulfilment';
import { reportError } from '@/server/report-error';
import { sendSoon } from '@/server/services';

export const dynamic = 'force-dynamic';

/**
 * Courier tracking webhooks: /api/v1/webhooks/shipping/{shiprocket|rocket|delhivery|fake}.
 * `rocket` is an alias for Shiprocket, whose panel refuses URLs containing its own name
 * (DECISIONS D-083). The token header is checked, events are deduplicated on webhook_events and
 * applied forward-only. Unknown AWBs answer 200 so the provider does not retry forever.
 */
const ALIASES: Record<string, string> = { rocket: 'shiprocket' };

export async function POST(
  req: Request,
  ctx: RouteContext<'/api/v1/webhooks/shipping/[provider]'>,
) {
  const { provider: raw } = await ctx.params;
  const provider = ALIASES[raw] ?? raw;
  const rawBody = await req.text();
  if (rawBody.length > 256_000)
    return NextResponse.json(
      { error: { code: 'too_large', message: 'body too large' } },
      { status: 413 },
    );
  try {
    const r = await handleShippingWebhook(await fulfilmentDeps(), {
      provider,
      headers: req.headers,
      rawBody,
    });
    if (r.status === 'invalid_signature') {
      logger.warn({ provider }, 'shipping webhook with a bad token');
      return NextResponse.json(
        { error: { code: 'invalid_signature', message: 'invalid token' } },
        { status: 401 },
      );
    }
    sendSoon();
    return NextResponse.json({ status: r.status });
  } catch (e) {
    logger.error({ err: e, provider }, 'shipping webhook failed');
    void reportError(e, { area: 'webhook', source: provider });
    return NextResponse.json(
      { error: { code: 'internal_error', message: 'retry later' } },
      { status: 500 },
    );
  }
}
