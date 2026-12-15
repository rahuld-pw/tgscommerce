'use client';

import { useActionState, useRef } from 'react';
import { type CartActionState, cartOptionsAction, updateCartItemAction } from '@/app/actions/cart';
import { t } from '@/lib/i18n';

/** Quantity and fulfilment selects that save as soon as they change. */
export function LineControls({
  itemId,
  quantity,
  max,
  fulfilment,
  pickupOptions,
  openBox,
  showOpenBox,
}: {
  itemId: string;
  quantity: number;
  max: number;
  fulfilment: string;
  pickupOptions: { value: string; label: string }[];
  openBox: boolean;
  showOpenBox: boolean;
}) {
  const [state, action, pending] = useActionState<CartActionState, FormData>(
    updateCartItemAction,
    null,
  );
  const ref = useRef<HTMLFormElement>(null);
  const submit = () => ref.current?.requestSubmit();
  const qtyMax = Math.max(quantity, Math.min(99, max));
  return (
    <form
      ref={ref}
      action={action}
      className="flex flex-wrap items-center gap-3 text-sm"
      aria-busy={pending}
    >
      <input type="hidden" name="itemId" value={itemId} />
      <label className="flex items-center gap-1">
        <span className="text-ink-500">{t.cart.quantity}</span>
        <select
          name="quantity"
          defaultValue={quantity}
          onChange={submit}
          className="h-9 rounded-md border border-ink-300 px-2"
        >
          {Array.from({ length: qtyMax }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1">
        <span className="sr-only">{t.cart.howToGet}</span>
        <select
          name="fulfilment"
          defaultValue={fulfilment}
          onChange={submit}
          className="h-9 max-w-64 rounded-md border border-ink-300 px-2"
          aria-label={t.cart.howToGet}
        >
          <option value="delivery">{t.cart.delivery}</option>
          {pickupOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {showOpenBox && (
        <label className="flex items-center gap-1">
          <input type="hidden" name="openBox" value="false" />
          <input
            type="checkbox"
            name="openBox"
            defaultChecked={openBox}
            onChange={(e) => {
              const hidden = e.currentTarget.previousElementSibling as HTMLInputElement;
              hidden.disabled = e.currentTarget.checked;
              submit();
            }}
          />
          {t.cart.openBox}
        </label>
      )}
      {state && !state.ok && <span className="text-danger">{state.message}</span>}
    </form>
  );
}

export function ShipTogetherToggle({ checked }: { checked: boolean }) {
  const [, action, pending] = useActionState<CartActionState, FormData>(cartOptionsAction, null);
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} action={action} aria-busy={pending} className="text-sm">
      <input type="hidden" name="intent" value="shipTogether" />
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          name="shipTogether"
          defaultChecked={checked}
          onChange={() => ref.current?.requestSubmit()}
          className="mt-1"
          data-testid="ship-together"
        />
        <span>
          <span className="font-medium">{t.cart.shipTogether}</span>
          <span className="block text-ink-500">{t.cart.shipTogetherHint}</span>
        </span>
      </label>
    </form>
  );
}

export function CouponForm({ code, problem }: { code: string | null; problem: string | null }) {
  const [state, action, pending] = useActionState<CartActionState, FormData>(
    cartOptionsAction,
    null,
  );
  return (
    <form action={action} className="space-y-1 text-sm" aria-busy={pending}>
      <label htmlFor="coupon" className="font-medium">
        {t.cart.coupon}
      </label>
      <div className="flex gap-2">
        <input
          id="coupon"
          name="couponCode"
          defaultValue={code ?? ''}
          className="h-9 flex-1 rounded-md border border-ink-300 px-2 uppercase"
          autoComplete="off"
        />
        <button
          name="intent"
          value="coupon"
          className="rounded-md border border-brand-600 px-3 font-medium text-brand-700"
        >
          {t.cart.applyCoupon}
        </button>
        {code && (
          <button name="intent" value="removeCoupon" className="px-2 text-ink-700 underline">
            {t.cart.removeCoupon}
          </button>
        )}
      </div>
      {problem && (
        <p className="text-danger" data-testid="coupon-problem">
          {problem}
        </p>
      )}
      {state && !state.ok && <p className="text-danger">{state.message}</p>}
    </form>
  );
}
