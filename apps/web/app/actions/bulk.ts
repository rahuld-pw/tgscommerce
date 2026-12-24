'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ZodError } from 'zod';
import {
  acceptBulkQuote,
  cancelMyBulkQuote,
  declineBulkQuote,
  DomainError,
  invalid,
  quoteBulk,
  recordBulkPayment,
  requestBulkQuote,
  saveInstitutionAccount,
} from '@gk/core';
import { format, t } from '@/lib/i18n';
import { bool, type FormState, int, nullable, paise, runAdmin, str } from '@/server/admin-action';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { fulfilmentActor, fulfilmentDeps } from '@/server/fulfilment';
import { sendSoon } from '@/server/services';

/** Bulk quotes for schools and institutions (D-180): the institution's side and the admin's. */
const B = t.bulk;
const done = (message: string): FormState => ({ ok: true, message, at: Date.now() });
const failed = (e: unknown): FormState => {
  if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
  if (e instanceof ZodError)
    return {
      ok: false,
      message: 'Please check the form',
      errors: e.issues.map((i) => `${i.path.join('.') || 'form'}: ${i.message}`),
      at: Date.now(),
    };
  throw e;
};

/** Ask for a quote for the SKU lines in the cart (`qty:<skuId>` inputs). */
export async function requestBulkAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser('/bulk');
  let made: { id: string; quoteNo: string };
  try {
    const lines: { skuId: string; quantity: number }[] = [];
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith('qty:')) continue;
      const quantity = Number(v);
      if (Number.isFinite(quantity) && quantity > 0) lines.push({ skuId: k.slice(4), quantity });
    }
    if (!lines.length) throw invalid('enter a quantity for at least one item');
    made = await requestBulkQuote(db(), user.userId, {
      institutionName: str(fd, 'institutionName') ?? '',
      gstin: nullable(fd, 'gstin'),
      contactName: str(fd, 'contactName') ?? '',
      phone: str(fd, 'phone') ?? '',
      email: nullable(fd, 'email'),
      locationId: nullable(fd, 'locationId'),
      neededBy: nullable(fd, 'neededBy'),
      message: str(fd, 'message') ?? '',
      lines,
    });
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/account/bulk');
  redirect(`/account/bulk/${made.id}?requested=${encodeURIComponent(made.quoteNo)}`);
}

export async function acceptBulkAction(id: string): Promise<FormState> {
  const user = await requireUser(`/account/bulk/${id}`);
  let orderNo: string;
  try {
    ({ orderNo } = await acceptBulkQuote(await fulfilmentDeps(), await fulfilmentActor(user), id));
  } catch (e) {
    return failed(e);
  }
  sendSoon();
  revalidatePath(`/account/bulk/${id}`);
  revalidatePath('/account/orders');
  return done(format(B.accepted, { no: orderNo }));
}

export async function cancelBulkAction(id: string): Promise<FormState> {
  const user = await requireUser(`/account/bulk/${id}`);
  try {
    await cancelMyBulkQuote(db(), user.userId, id);
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/account/bulk/${id}`);
  return done(B.cancelled1);
}

const adminPaths = (id: string) => [`/admin/bulk/${id}`, '/admin/bulk', '/admin'];

/** Admin: price each line (`price:<itemId>` rupees, `qty:<itemId>`). */
export const quoteBulkAction = async (id: string, _: FormState, fd: FormData) =>
  runAdmin(async (ctx) => {
    const lines: { itemId: string; quantity: number; unitPricePaise: number }[] = [];
    for (const [k] of fd.entries()) {
      if (!k.startsWith('price:')) continue;
      const itemId = k.slice(6);
      lines.push({
        itemId,
        quantity: int(fd, `qty:${itemId}`) ?? 0,
        unitPricePaise: paise(fd, k) ?? Number.NaN,
      });
    }
    await quoteBulk(ctx, {
      quoteId: id,
      locationId: str(fd, 'locationId') ?? '',
      validUntil: str(fd, 'validUntil') ?? '',
      onAccount: bool(fd, 'onAccount'),
      adminNote: str(fd, 'adminNote') ?? '',
      lines,
    });
    sendSoon();
    return B.quoted;
  }, adminPaths(id));

export const declineBulkAction = async (id: string, _: FormState, fd: FormData) =>
  runAdmin(async (ctx) => {
    await declineBulkQuote(ctx, id, str(fd, 'declineNote') ?? '');
    sendSoon();
    return B.declined1;
  }, adminPaths(id));

export const bulkPaymentAction = async (id: string, _: FormState, fd: FormData) =>
  runAdmin(async (ctx) => {
    const method = str(fd, 'method');
    await recordBulkPayment(ctx, {
      quoteId: id,
      amountPaise: paise(fd, 'amount') ?? Number.NaN,
      method: method === 'cheque' || method === 'upi' ? method : 'bank_transfer',
      reference: str(fd, 'reference') ?? '',
    });
    return B.paymentSaved;
  }, adminPaths(id));

export const saveAccountAction = async (_: FormState, fd: FormData) =>
  runAdmin(
    async (ctx) => {
      await saveInstitutionAccount(ctx, {
        userId: str(fd, 'userId') ?? '',
        name: str(fd, 'accountName') ?? '',
        gstin: nullable(fd, 'accountGstin'),
        billingAddress: nullable(fd, 'billingAddress'),
        creditLimitPaise: paise(fd, 'creditLimit') ?? Number.NaN,
        creditDays: int(fd, 'creditDays') ?? 30,
      });
      return B.accountSaved;
    },
    ['/admin/bulk'],
  );
