import { hmacHex, safeEqualHex } from './hmac';
import { parseRazorpayEvent } from './razorpay-events';
import {
  type CheckoutCallback,
  type CreateOrderInput,
  type PaymentProvider,
  PaymentProviderError,
  type ProviderOrder,
  type ProviderPaymentRecord,
  type ProviderRefund,
  type ProviderRefundRecord,
  type RefundInput,
  type TimeRange,
} from './types';

/** Most rows one list call reads (100 per page). */
const MAX_LIST_PAGES = 100;

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createRazorpayProvider(cfg: RazorpayConfig): PaymentProvider {
  const base = cfg.baseUrl ?? 'https://api.razorpay.com/v1';
  const doFetch = cfg.fetch ?? fetch;
  const auth = 'Basic ' + Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');

  async function call<T>(path: string, body: unknown, headers: Record<string, string> = {}) {
    const res = await doFetch(`${base}${path}`, {
      method: 'POST',
      headers: { authorization: auth, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 10_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; description?: string };
    } & T;
    if (!res.ok) {
      throw new PaymentProviderError(
        json.error?.description ?? `razorpay ${path} failed (${res.status})`,
        res.status,
        json.error?.code,
      );
    }
    return json;
  }

  /** GET a collection page by page (`count` = 100, `skip` advancing) within a time range. */
  async function list<T>(path: string, range: TimeRange): Promise<T[]> {
    const out: T[] = [];
    const from = Math.floor(range.from.getTime() / 1000);
    const to = Math.floor(range.to.getTime() / 1000);
    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      const res = await doFetch(
        `${base}${path}?from=${from}&to=${to}&count=100&skip=${page * 100}`,
        {
          headers: { authorization: auth },
          signal: AbortSignal.timeout(cfg.timeoutMs ?? 10_000),
        },
      ).catch((e: unknown) => {
        throw new PaymentProviderError(`could not reach Razorpay: ${(e as Error).message}`);
      });
      const json = (await res.json().catch(() => ({}))) as {
        items?: T[];
        error?: { code?: string; description?: string };
      };
      if (!res.ok)
        throw new PaymentProviderError(
          json.error?.description ?? `razorpay ${path} failed (${res.status})`,
          res.status,
          json.error?.code,
        );
      const items = json.items ?? [];
      out.push(...items);
      if (items.length < 100) return out;
    }
    throw new PaymentProviderError(`more than ${MAX_LIST_PAGES * 100} rows in ${path}`);
  }

  return {
    name: 'razorpay',
    async listPayments(range): Promise<ProviderPaymentRecord[]> {
      const rows = await list<{
        id: string;
        order_id: string | null;
        amount: number;
        amount_refunded?: number;
        status: string;
        method?: string | null;
        created_at: number;
      }>('/payments', range);
      return rows.map((r) => ({
        id: r.id,
        orderId: r.order_id ?? null,
        amountPaise: r.amount,
        amountRefundedPaise: r.amount_refunded ?? 0,
        status: (['created', 'authorized', 'captured', 'refunded', 'failed'] as const).includes(
          r.status as never,
        )
          ? (r.status as ProviderPaymentRecord['status'])
          : 'created',
        method: r.method ?? null,
        createdAt: new Date(r.created_at * 1000),
      }));
    },
    async listRefunds(range): Promise<ProviderRefundRecord[]> {
      const rows = await list<{
        id: string;
        payment_id: string;
        amount: number;
        status: string;
        created_at: number;
      }>('/refunds', range);
      return rows.map((r) => ({
        id: r.id,
        paymentId: r.payment_id,
        amountPaise: r.amount,
        status:
          r.status === 'processed' ? 'processed' : r.status === 'failed' ? 'failed' : 'pending',
        createdAt: new Date(r.created_at * 1000),
      }));
    },
    publicKey: cfg.keyId,
    async checkKeys() {
      const res = await doFetch(`${base}/orders?count=1`, {
        headers: { authorization: auth },
        signal: AbortSignal.timeout(cfg.timeoutMs ?? 10_000),
      }).catch((e: unknown) => {
        throw new PaymentProviderError(`could not reach Razorpay: ${(e as Error).message}`);
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          error?: { code?: string; description?: string };
        };
        throw new PaymentProviderError(
          json.error?.description ?? `razorpay rejected the keys (${res.status})`,
          res.status,
          json.error?.code,
        );
      }
    },
    async createOrder(input: CreateOrderInput): Promise<ProviderOrder> {
      if (!Number.isInteger(input.amountPaise) || input.amountPaise < 100)
        throw new PaymentProviderError('amount must be at least ₹1');
      const o = await call<{ id: string; amount: number; currency: string }>('/orders', {
        amount: input.amountPaise,
        currency: 'INR',
        receipt: input.receipt.slice(0, 40),
        notes: input.notes ?? {},
      });
      if (o.amount !== input.amountPaise)
        throw new PaymentProviderError('provider order amount mismatch');
      return { id: o.id, amountPaise: o.amount, currency: 'INR' };
    },
    verifyCheckout(cb: CheckoutCallback): boolean {
      return safeEqualHex(cb.signature, hmacHex(cfg.keySecret, `${cb.orderId}|${cb.paymentId}`));
    },
    verifyWebhook(rawBody, signature) {
      return !!signature && safeEqualHex(signature, hmacHex(cfg.webhookSecret, rawBody));
    },
    parseWebhook: parseRazorpayEvent,
    async refund(input: RefundInput): Promise<ProviderRefund> {
      const r = await call<{ id: string; status: string }>(
        `/payments/${encodeURIComponent(input.paymentId)}/refund`,
        {
          amount: input.amountPaise,
          notes: input.notes ?? {},
          receipt: input.idempotencyKey.slice(0, 40),
        },
        { 'x-razorpay-idempotency-key': input.idempotencyKey },
      );
      return {
        id: r.id,
        status:
          r.status === 'processed' ? 'processed' : r.status === 'failed' ? 'failed' : 'pending',
      };
    },
  };
}
