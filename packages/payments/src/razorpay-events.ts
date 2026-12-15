import { sha256Hex } from './hmac';
import type { PaymentEvent, PaymentEventType } from './types';

const KNOWN: ReadonlySet<string> = new Set([
  'payment.authorized',
  'payment.captured',
  'payment.failed',
  'order.paid',
  'refund.processed',
  'refund.failed',
]);

interface RazorpayEntity {
  id?: string;
  order_id?: string | null;
  payment_id?: string | null;
  amount?: number;
  method?: string | null;
  error_reason?: string | null;
  error_description?: string | null;
}

/** Razorpay-shaped webhook body → PaymentEvent (shared by the real and fake adapters). */
export function parseRazorpayEvent(rawBody: string, eventIdHeader: string | null): PaymentEvent {
  const body = JSON.parse(rawBody) as {
    event?: string;
    payload?: {
      payment?: { entity?: RazorpayEntity };
      order?: { entity?: RazorpayEntity };
      refund?: { entity?: RazorpayEntity };
    };
  };
  const type = (KNOWN.has(body.event ?? '') ? body.event : 'other') as PaymentEventType;
  const payment = body.payload?.payment?.entity;
  const order = body.payload?.order?.entity;
  const refund = body.payload?.refund?.entity;
  return {
    // Razorpay sends X-Razorpay-Event-Id; fall back to a body hash so retries still dedupe.
    eventId: eventIdHeader || `sha256:${sha256Hex(rawBody)}`,
    type,
    providerOrderId: payment?.order_id ?? order?.id ?? null,
    providerPaymentId: payment?.id ?? refund?.payment_id ?? null,
    amountPaise: typeof payment?.amount === 'number' ? payment.amount : (order?.amount ?? null),
    method: payment?.method ?? null,
    errorReason: payment?.error_description ?? payment?.error_reason ?? null,
    raw: body,
  };
}
