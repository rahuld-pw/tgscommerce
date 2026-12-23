'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useActionState } from 'react';
import { watchStockAction } from '@/app/actions/stock-alerts';
import { format, t } from '@/lib/i18n';

const S = t.stockAlerts;

export type StockAlertProps = {
  signedIn: boolean;
  /** SKUs the shopper already waits for. */
  watching: string[];
  /** This page, to come back to after logging in. */
  next: string;
};

/** "Notify me when it's back" for a sold-out SKU at the shopper's pincode (D-168). */
export function StockAlertButton({
  skuId,
  pincode,
  signedIn,
  watching,
  next,
}: StockAlertProps & { skuId: string; pincode: string }) {
  const [state, action, pending] = useActionState(
    watchStockAction.bind(null, skuId, pincode, next),
    null,
  );
  const on = watching.includes(skuId) || state?.ok;
  if (on)
    return (
      <p
        className="rounded-xl bg-green-50 px-3 py-2 text-sm text-emerald-700"
        data-testid="stock-alert"
      >
        {format(S.watching, { pincode })}
      </p>
    );
  if (!signedIn)
    return (
      <Link
        href={`/login?next=${encodeURIComponent(next)}` as Route}
        className="flex h-11 items-center justify-center rounded-full border border-ink-300 text-sm font-semibold text-ink-900 hover:bg-ink-100"
        data-testid="stock-alert"
      >
        {S.login}
      </Link>
    );
  return (
    <form action={action} className="space-y-1" data-testid="stock-alert">
      <button
        type="submit"
        disabled={pending}
        className="flex h-11 w-full items-center justify-center rounded-full border border-brand-600 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
      >
        {S.notify}
      </button>
      <p className="text-center text-xs text-ink-500">{format(S.notifyHint, { pincode })}</p>
      {state && !state.ok && <p className="text-sm text-rose-700">{state.message}</p>}
    </form>
  );
}
