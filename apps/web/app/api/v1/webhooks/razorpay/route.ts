import { NextResponse } from 'next/server';
import { handlePaymentWebhook } from '@gk/core';
import { logger } from '@gk/logger';
import { checkoutDeps } from '@/server/cart';
import { sendSoon } from '@/server/services';
import { reportError } from '@/server/report-error';

export const dynamic = 'force-dynamic';

/**
 * Payment webhooks (Razorpay; the fake provider in dev/CI uses the same format). The signature
 * is checked over the raw body and events are deduplicated on (source, event id). Anything but a
 * 2xx makes the provider retry, so only signature failures and server errors return one.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  try {
    const r = await handlePaymentWebhook(await checkoutDeps(), {
      rawBody,
      signature: req.headers.get('x-razorpay-signature'),
      eventIdHeader: req.headers.get('x-razorpay-event-id'),
    });
    if (r.status === 'invalid_signature') {
      logger.warn({ eventId: r.event?.eventId }, 'payment webhook with a bad signature');
      return NextResponse.json(
        { error: { code: 'invalid_signature', message: 'invalid signature' } },
        { status: 400 },
      );
    }
    sendSoon();
    return NextResponse.json({ status: r.status });
  } catch (e) {
    logger.error({ err: e }, 'payment webhook failed');
    void reportError(e, { area: 'webhook', source: 'razorpay' });
    return NextResponse.json(
      { error: { code: 'internal_error', message: 'retry later' } },
      { status: 500 },
    );
  }
}
