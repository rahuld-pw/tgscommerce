import { hmacHex } from './hmac';
import { createFakeProvider } from './fake';
import { createRazorpayProvider } from './razorpay';
import type { PaymentProvider } from './types';

export * from './types';
export { createRazorpayProvider, type RazorpayConfig } from './razorpay';
export {
  createFakeProvider,
  fakeCheckoutSignature,
  fakeId,
  fakeSign,
  fakeWebhookSecret,
} from './fake';
export { parseRazorpayEvent } from './razorpay-events';
export { isUpiVpa, upiPayUri, type UpiPayInput } from './upi';

export interface PaymentsEnv {
  PAYMENTS_PROVIDER?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  SESSION_SECRET: string;
}

/** The fake provider's signing secret (dev checkout page and tests derive it the same way). */
export const fakePaymentsSecret = (sessionSecret: string) =>
  hmacHex(sessionSecret, 'gk-fake-payments');

export function createPayments(env: PaymentsEnv): PaymentProvider {
  if (env.PAYMENTS_PROVIDER === 'razorpay') {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET)
      throw new Error(
        'RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are required',
      );
    return createRazorpayProvider({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    });
  }
  return createFakeProvider({ secret: fakePaymentsSecret(env.SESSION_SECRET) });
}
