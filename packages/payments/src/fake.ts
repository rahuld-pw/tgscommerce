import { randomBytes } from 'node:crypto';
import { hmacHex, safeEqualHex } from './hmac';
import { parseRazorpayEvent } from './razorpay-events';
import { type PaymentProvider, PaymentProviderError } from './types';

/**
 * Dev/CI provider. Behaves like Razorpay (same signatures and webhook shape) without the network:
 * the web app's fake checkout page calls `fakeCheckoutSignature` to "pay".
 */
export interface FakeConfig {
  /** Secret for checkout and webhook signatures (derived from SESSION_SECRET by createPayments). */
  secret: string;
}

export const fakeWebhookSecret = (secret: string) => hmacHex(secret, 'fake-webhook');

export function fakeCheckoutSignature(secret: string, orderId: string, paymentId: string): string {
  return hmacHex(secret, `${orderId}|${paymentId}`);
}

/** Sign a webhook body the way the fake provider expects (tests, dev tooling). */
export function fakeSign(secret: string, rawBody: string): string {
  return hmacHex(fakeWebhookSecret(secret), rawBody);
}

export const fakeId = (prefix: 'order' | 'pay' | 'rfnd') =>
  `fake_${prefix}_${randomBytes(9).toString('base64url')}`;

export function createFakeProvider(cfg: FakeConfig): PaymentProvider {
  const webhookSecret = fakeWebhookSecret(cfg.secret);
  return {
    name: 'fake',
    publicKey: 'fake_key',
    async createOrder(input) {
      if (!Number.isInteger(input.amountPaise) || input.amountPaise < 100)
        throw new PaymentProviderError('amount must be at least ₹1');
      return { id: fakeId('order'), amountPaise: input.amountPaise, currency: 'INR' };
    },
    verifyCheckout(cb) {
      return safeEqualHex(
        cb.signature,
        fakeCheckoutSignature(cfg.secret, cb.orderId, cb.paymentId),
      );
    },
    verifyWebhook(rawBody, signature) {
      return !!signature && safeEqualHex(signature, hmacHex(webhookSecret, rawBody));
    },
    parseWebhook: parseRazorpayEvent,
    async refund() {
      return { id: fakeId('rfnd'), status: 'processed' };
    },
  };
}
