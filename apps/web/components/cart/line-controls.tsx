'use client';

import { useActionState, useRef } from 'react';
import { type CartActionState, cartOptionsAction, updateCartItemAction } from '@/app/actions/cart';
import { MinusIcon, PlusIcon, TicketIcon } from '@/components/icons';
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
  const step =
    'grid size-9 place-items-center rounded-full text-ink-900 transition hover:bg-white disabled:opacity-40';
  return (
    <form
      ref={ref}
      action={action}
      className="flex flex-wrap items-center gap-2 text-sm"
      aria-busy={pending}
    >
      <input type="hidden" name="itemId" value={itemId} />
      {/* The +/− buttons send their own quantity; changing the other choices sends none. */}
      <div
        role="group"
        aria-label={t.cart.quantity}
        className={`flex items-center rounded-full bg-canvas p-0.5 ring-1 ring-ink-300/70 ${pending ? 'opacity-60' : ''}`}
      >
        <button
          type="submit"
          name="quantity"
          value={quantity - 1}
          disabled={quantity <= 1 || pending}
          className={step}
          aria-label={t.cart.decrease}
        >
          <MinusIcon className="size-4" />
        </button>
        <span className="min-w-8 text-center font-bold tabular-nums" data-testid="line-qty">
          {quantity}
        </span>
        <button
          type="submit"
          name="quantity"
          value={quantity + 1}
          disabled={quantity >= qtyMax || pending}
          className={step}
          aria-label={t.cart.increase}
        >
          <PlusIcon className="size-4" />
        </button>
      </div>
      <label className="flex items-center">
        <span className="sr-only">{t.cart.howToGet}</span>
        <select
          name="fulfilment"
          defaultValue={fulfilment}
          onChange={submit}
          className="h-10 max-w-64 rounded-full border border-ink-300/80 bg-white pr-8 pl-3 font-medium"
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
        <label className="flex items-center gap-1.5 rounded-full bg-canvas px-3 py-2 ring-1 ring-ink-300/60">
          <input type="hidden" name="openBox" value="false" />
          <input
            type="checkbox"
            name="openBox"
            defaultChecked={openBox}
            className="accent-brand-700"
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
    <form
      ref={ref}
      action={action}
      aria-busy={pending}
      className="rounded-2xl bg-white p-4 text-sm shadow-card ring-1 ring-ink-300/60"
    >
      <input type="hidden" name="intent" value="shipTogether" />
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          name="shipTogether"
          defaultChecked={checked}
          onChange={() => ref.current?.requestSubmit()}
          className="mt-1 size-4 accent-brand-700"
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
      <label htmlFor="coupon" className="flex items-center gap-1.5 font-semibold text-ink-900">
        <TicketIcon className="size-4 text-brand-600" />
        {t.cart.coupon}
      </label>
      <div className="flex gap-2">
        <input
          id="coupon"
          name="couponCode"
          defaultValue={code ?? ''}
          className="h-10 min-w-0 flex-1 rounded-full border border-dashed border-brand-400 bg-brand-50/40 px-4 font-semibold tracking-wider uppercase placeholder:font-normal placeholder:tracking-normal placeholder:normal-case"
          placeholder={t.cart.couponPlaceholder}
          autoComplete="off"
        />
        <button
          name="intent"
          value="coupon"
          className="h-10 rounded-full bg-ink-900 px-4 font-semibold text-white hover:bg-ink-700"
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
