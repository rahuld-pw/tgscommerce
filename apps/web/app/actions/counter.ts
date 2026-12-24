'use server';

import QRCode from 'qrcode';
import {
  type CounterItem,
  type CounterLineInput,
  counterLookup,
  counterQuote,
  type CounterQuote,
  counterSale,
  type CounterSaleResult,
  DomainError,
  pickupUpiUri,
  setSkuBarcode,
  type StorePaymentMethod,
} from '@gk/core';
import { logger } from '@gk/logger';
import { type FormState, nullable, runStore, str } from '@/server/admin-action';
import { requirePanel } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { fulfilmentActor, fulfilmentDeps } from '@/server/fulfilment';
import { reportError } from '@/server/report-error';
import { adminContext, sendSoon } from '@/server/services';

const req = (fd: FormData, k: string) => str(fd, k) ?? '';

async function storeCtx() {
  const user = await requirePanel('store', '/store');
  return { user, ctx: await adminContext(user) };
}

type Result<T> = { ok: true; value: T } | { ok: false; message: string };

async function safely<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message };
    logger.error({ err: e }, 'counter action failed');
    void reportError(e, { area: 'counter' });
    return { ok: false, message: 'Something went wrong' };
  }
}

/** Scan or search: items with their shelf price and free stock here. */
export async function counterLookupAction(
  locationId: string,
  query: string,
): Promise<Result<CounterItem[]>> {
  const { ctx } = await storeCtx();
  return safely(() => counterLookup(ctx, locationId, String(query ?? '')));
}

export type CounterBill = CounterQuote & { upiQr: string | null };

/** The bill as the server prices it, with a UPI QR for exactly the total when a UPI id is set. */
export async function counterQuoteAction(
  locationId: string,
  lines: CounterLineInput[],
): Promise<Result<CounterBill>> {
  const { ctx } = await storeCtx();
  return safely(async () => {
    const q = await counterQuote(ctx, locationId, Array.isArray(lines) ? lines.slice(0, 80) : []);
    const uri =
      q.totalPaise > 0
        ? await pickupUpiUri(ctx.db, {
            amountPaise: q.totalPaise,
            shipmentNo: 'COUNTER',
            orderNo: 'Counter sale',
            fallbackName: (await siteBrand()).name,
          })
        : null;
    return {
      ...q,
      upiQr: uri ? await QRCode.toString(uri, { type: 'svg', margin: 1, width: 180 }) : null,
    };
  });
}

export interface CounterSaleForm {
  lines: CounterLineInput[];
  method: StorePaymentMethod;
  reference?: string | null;
  tenderedPaise?: number | null;
  phone?: string | null;
  name?: string | null;
  expectedTotalPaise: number;
  key: string;
}

/** Ring up the sale: one transaction from price check to a delivered order. */
export async function counterSaleAction(
  locationId: string,
  form: CounterSaleForm,
): Promise<Result<CounterSaleResult>> {
  const user = await requirePanel('store', '/store');
  const actor = await fulfilmentActor(user);
  const r = await safely(async () =>
    counterSale(await fulfilmentDeps(), actor, {
      locationId,
      lines: form.lines,
      payment: {
        method: form.method,
        reference: form.reference ?? null,
        tenderedPaise: form.tenderedPaise ?? null,
      },
      customer: { phone: form.phone ?? null, name: form.name ?? null },
      expectedTotalPaise: form.expectedTotalPaise,
      idempotencyKey: form.key,
    }),
  );
  if (r.ok) sendSoon();
  return r;
}

/** Managers set an item's printed barcode from the labels page. */
export async function setBarcodeAction(
  locationId: string,
  _p: FormState,
  fd: FormData,
): Promise<FormState> {
  return runStore(
    async (ctx) => {
      await setSkuBarcode(ctx, locationId, req(fd, 'skuId'), nullable(fd, 'barcode'));
      return 'Barcode saved';
    },
    [`/store/${locationId}/counter/labels`],
  );
}
