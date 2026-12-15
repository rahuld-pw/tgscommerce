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
}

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
