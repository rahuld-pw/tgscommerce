'use client';

import { useActionState, useEffect, useState } from 'react';
import { quickAddAction } from '@/app/actions/cart';
import { format, t } from '@/lib/i18n';
import { CheckIcon, PlusIcon } from '@/components/icons';
import { openCartDrawer } from './cart-drawer';

/**
 * "Add" on a product card for products without variants. Sends only the SKU id; the server picks
 * delivery or pickup and re-checks availability and price.
 */
export function QuickAdd({ skuId, name }: { skuId: string; name: string }) {
  const [state, action, pending] = useActionState(quickAddAction, null);
  // The tick shows for 2 s after each successful add (state.at changes every time).
  const [settledAt, setSettledAt] = useState(0);
  useEffect(() => {
    if (!state?.ok) return;
    openCartDrawer();
    const id = window.setTimeout(() => setSettledAt(state.at), 2000);
    return () => window.clearTimeout(id);
  }, [state]);
  const justAdded = !!state?.ok && settledAt !== state.at;

  return (
    <form action={action} className="flex flex-col items-stretch gap-1" data-testid="quick-add">
      <input type="hidden" name="skuId" value={skuId} />
      <button
        type="submit"
        disabled={pending}
        aria-label={format(t.catalog.quickAddLabel, { name })}
        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-brand-600 bg-brand-50 text-sm font-semibold text-brand-700 transition hover:bg-brand-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60 data-[added=true]:border-success data-[added=true]:bg-success data-[added=true]:text-white"
        data-added={justAdded}
      >
        {justAdded ? (
          <CheckIcon className="size-4" />
        ) : (
          <PlusIcon className={`size-4 ${pending ? 'animate-pulse' : ''}`} />
        )}
        {justAdded ? t.catalog.quickAdded : t.catalog.quickAdd}
      </button>
      {state && !state.ok && (
        <p role="status" className="text-center text-xs text-danger">
          {state.message}
        </p>
      )}
    </form>
  );
}
