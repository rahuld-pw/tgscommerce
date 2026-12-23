export interface CreateOrderInput {
  amountPaise: number;
  /** Our reference (checkout session id), max 40 chars. */
  receipt: string;
  notes?: Record<string, string>;
}

export interface ProviderOrder {
  id: string;
  amountPaise: number;
  currency: 'INR';
}

export interface CheckoutCallback {
  orderId: string;
  paymentId: string;
  signature: string;
}

export type PaymentEventType =
  | 'payment.authorized'
  | 'payment.captured'
  | 'payment.failed'
  | 'order.paid'
  | 'refund.processed'
  | 'refund.failed'
  | 'other';

export interface PaymentEvent {
  /** Provider's unique event id (idempotency key in webhook_events). */
  eventId: string;
  type: PaymentEventType;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountPaise: number | null;
  method: string | null;
  errorReason: string | null;
  raw: unknown;
}

export interface RefundInput {
  paymentId: string;
  amountPaise: number;
  /** Sent to the provider so retries never refund twice. */
  idempotencyKey: string;
  notes?: Record<string, string>;
}

export interface ProviderRefund {
  id: string;
  status: 'pending' | 'processed' | 'failed';
}

/** A payment as the provider records it (daily payment check, D-161). */
export interface ProviderPaymentRecord {
  id: string;
  /** Provider order id (ours is the checkout session's). */
  orderId: string | null;
  amountPaise: number;
  amountRefundedPaise: number;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method: string | null;
  createdAt: Date;
}

/** A refund as the provider records it (daily payment check, D-161). */
export interface ProviderRefundRecord {
  id: string;
  paymentId: string;
  amountPaise: number;
  status: 'pending' | 'processed' | 'failed';
  createdAt: Date;
}

export interface TimeRange {
  from: Date;
  to: Date;
}

export interface PaymentProvider {
  readonly name: 'razorpay' | 'fake';
  /** Public key the browser/app needs to open the checkout (Razorpay key id). */
  readonly publicKey: string;
  createOrder(input: CreateOrderInput): Promise<ProviderOrder>;
  /** True when the checkout callback was signed by the provider for this order. */
  verifyCheckout(cb: CheckoutCallback): boolean;
  /** True when the raw webhook body carries a valid signature. */
  verifyWebhook(rawBody: string, signature: string | null): boolean;
  /** Parse a verified webhook. `eventIdHeader` is the provider's event id header, if any. */
  parseWebhook(rawBody: string, eventIdHeader: string | null): PaymentEvent;
  refund(input: RefundInput): Promise<ProviderRefund>;
  /** Makes one harmless authenticated call; throws `PaymentProviderError` if the keys are rejected. */
  checkKeys?(): Promise<void>;
  /** Payments created in the range (daily payment check). Absent: the check skips the provider. */
  listPayments?(range: TimeRange): Promise<ProviderPaymentRecord[]>;
  /** Refunds created in the range (daily payment check). */
  listRefunds?(range: TimeRange): Promise<ProviderRefundRecord[]>;
}

/** `test` or `live` from a Razorpay key id (rzp_test_… / rzp_live_…), else null. */
export function razorpayMode(keyId: string | null | undefined): 'test' | 'live' | null {
  const m = /^rzp_(test|live)_[A-Za-z0-9]+$/.exec(keyId?.trim() ?? '');
  return m ? (m[1] as 'test' | 'live') : null;
}

/** Events the Razorpay webhook must send (the dashboard's checkboxes). */
export const RAZORPAY_WEBHOOK_EVENTS = [
  'payment.authorized',
  'payment.captured',
  'payment.failed',
  'order.paid',
  'refund.processed',
  'refund.failed',
] as const;

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'PaymentProviderError';
  }
}
