'use server';

import { revalidatePath } from 'next/cache';
import { cancelStockAlert, DomainError, watchStock } from '@gk/core';
import { t } from '@/lib/i18n';
import type { FormState } from '@/server/admin-action';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

const S = t.stockAlerts;
const failed = (e: unknown): FormState => {
  if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
  throw e;
};

/** Wait for a sold-out item at the shopper's pincode (D-168). */
export async function watchStockAction(
  skuId: string,
  pincode: string,
  next: string,
  _: FormState,
): Promise<FormState> {
  const user = await requireUser(next);
  try {
    await watchStock(db(), user.userId, { skuId, pincode });
    revalidatePath(next.split('?')[0]!);
    return { ok: true, message: S.saved, at: Date.now() };
  } catch (e) {
    return failed(e);
  }
}

export async function cancelStockAlertAction(alertId: string, _: FormState): Promise<FormState> {
  const user = await requireUser('/account');
  try {
    await cancelStockAlert(db(), user.userId, alertId);
    revalidatePath('/account');
    return { ok: true, message: S.stopped, at: Date.now() };
  } catch (e) {
    return failed(e);
  }
}
