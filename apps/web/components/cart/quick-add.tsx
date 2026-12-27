'use client';

import { useActionState, useEffect, useRef } from 'react';
import { quickCartAction } from '@/app/actions/cart';
import { format, t } from '@/lib/i18n';
import { MinusIcon, PlusIcon } from '@/components/icons';
import { flyToCart } from '@/lib/fx';
import { openCartDrawer } from './cart-drawer';
import { setCartQuantities, useCartQuantity } from './cart-quantities';

/**
 * "Add" on a product card for products without variants; once the item is in the cart it turns
 * into − n + (D-110). Sends only the SKU id; the server picks delivery or pickup, re-checks
 * availability and price, and returns the cart's quantities.
 */
export function QuickAdd({ skuId, name }: { skuId: string; name: string }) {
  const [state, action, pending] = useActionState(quickCartAction, null);
  const qty = useCartQuantity(skuId);
  const firstAdd = useRef(false);
  const lastOp = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state?.ok || !state.quantities) return;
    setCartQuantities(state.quantities);
    // Slide the cart in after the first add only; +/− just update the count.
    if (firstAdd.current) {
      flyToCart(formRef.current);
      // Let the picture land before the cart slides in.
      window.setTimeout(openCartDrawer, 650);
    } else if (lastOp.current === 'add') flyToCart(formRef.current);
    firstAdd.current = false;
  }, [state]);

  const btn =
    'inline-flex h-9 items-center justify-center rounded-xl text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60';

  return (
    <form
      action={action}
      ref={formRef}
      onSubmit={(e) => {
        const sub = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        lastOp.current = sub?.value ?? null;
      }}
      className="flex flex-col items-stretch gap-1"
      data-testid="quick-add"
      aria-busy={pending}
    >
      <input type="hidden" name="skuId" value={skuId} />
      {qty === 0 ? (
        <button
          type="submit"
          name="op"
          value="add"
          disabled={pending}
          onClick={() => (firstAdd.current = true)}
          aria-label={format(t.catalog.quickAddLabel, { name })}
          className={`${btn} w-full gap-1.5 bg-brand-600 text-white shadow-sm hover:bg-brand-700 active:scale-[0.98]`}
        >
          <PlusIcon className={`size-4 ${pending ? 'animate-pulse' : ''}`} />
          {t.catalog.quickAdd}
        </button>
      ) : (
        <div
          className="flex items-center justify-between gap-1 rounded-xl bg-brand-600 p-0.5 text-white"
          data-testid="quick-stepper"
        >
          <button
            type="submit"
            name="op"
            value="remove"
            disabled={pending}
            aria-label={format(t.catalog.decrease, { name })}
            className={`${btn} w-9 shrink-0 hover:bg-white/20`}
          >
            <MinusIcon className="size-4" />
          </button>
          <span
            className="min-w-0 truncate text-sm font-bold"
            aria-live="polite"
            data-testid="quick-qty"
          >
            {format(t.catalog.inCart, { n: qty })}
          </span>
          <button
            type="submit"
            name="op"
            value="add"
            disabled={pending}
            aria-label={format(t.catalog.increase, { name })}
            className={`${btn} w-9 shrink-0 hover:bg-white/20`}
          >
            <PlusIcon className="size-4" />
          </button>
        </div>
      )}
      {state && !state.ok && state.message && (
        <p role="status" className="text-center text-xs text-danger">
          {state.message}
        </p>
      )}
    </form>
  );
}
