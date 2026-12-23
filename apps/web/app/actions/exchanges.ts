'use server';

import { revalidatePath } from 'next/cache';
import {
  cancelExchangeAtStore,
  cancelMyExchange,
  completeExchange,
  deskExchange,
  DomainError,
  type ExchangeCondition,
  requestExchange,
} from '@gk/core';
import { exchangeRequestSchema } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { shortDate } from '@/lib/catalog-format';
import { type FormState, int, runStore, str } from '@/server/admin-action';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { env } from '@/server/env';

const X = t.exchanges;
const done = (message: string): FormState => ({ ok: true, message, at: Date.now() });
const failed = (e: unknown): FormState => {
  if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
  throw e;
};
const condition = (fd: FormData): ExchangeCondition =>
  str(fd, 'condition') === 'damaged' ? 'damaged' : 'resellable';
const payment = (fd: FormData) => {
  const method = str(fd, 'method');
  return method ? { method, reference: str(fd, 'reference') ?? null } : null;
};
const storePaths = (loc: string) => [`/store/${loc}/exchanges`, `/store/${loc}/till`];

/** A parent asks for another size (D-167): ids and a quantity; the server prices the rest. */
export async function requestExchangeAction(
  orderNo: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await requireUser(`/orders/${orderNo}`);
  const input = exchangeRequestSchema.safeParse({
    orderItemId: str(fd, 'orderItemId'),
    toSkuId: str(fd, 'toSkuId'),
    quantity: int(fd, 'quantity') ?? 1,
    locationId: str(fd, 'locationId'),
    reason: str(fd, 'reason') ?? null,
  });
  if (!input.success) return { ok: false, message: t.common.error, at: Date.now() };
  try {
    const r = await requestExchange(db(), user.userId, { orderNo, ...input.data });
    revalidatePath(`/orders/${orderNo}`);
    return done(format(X.requested, { date: shortDate(r.holdUntil.slice(0, 10)) }));
  } catch (e) {
    return failed(e);
  }
}

export async function cancelMyExchangeAction(
  orderNo: string,
  exchangeId: string,
  _: FormState,
): Promise<FormState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    await cancelMyExchange(db(), user.userId, exchangeId);
    revalidatePath(`/orders/${orderNo}`);
    return done(X.cancelled);
  } catch (e) {
    return failed(e);
  }
}

/** The desk completes a held exchange when the parent brings the old size in. */
export const completeExchangeAction = async (
  loc: string,
  exchangeId: string,
  _: FormState,
  fd: FormData,
) =>
  runStore(async (ctx) => {
    const r = await completeExchange(ctx, env().CODE_PEPPER, {
      exchangeId,
      condition: condition(fd),
      payment: payment(fd),
    });
    return format(X.completed, { no: r.exchangeNo });
  }, storePaths(loc));

export const cancelStoreExchangeAction = async (loc: string, exchangeId: string, _: FormState) =>
  runStore(async (ctx) => {
    await cancelExchangeAtStore(ctx, exchangeId);
    return X.cancelled;
  }, storePaths(loc));

/** Walk-in exchange done at once at the desk. */
export const deskExchangeAction = async (
  loc: string,
  orderNo: string,
  _: FormState,
  fd: FormData,
) =>
  runStore(async (ctx) => {
    const r = await deskExchange(ctx, env().CODE_PEPPER, {
      locationId: loc,
      orderNo,
      orderItemId: str(fd, 'orderItemId') ?? '',
      toSkuId: str(fd, 'toSkuId') ?? '',
      quantity: int(fd, 'quantity') ?? 1,
      condition: condition(fd),
      payment: payment(fd),
    });
    return format(X.completed, { no: r.exchangeNo });
  }, storePaths(loc));
