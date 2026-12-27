'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import type { ItemAvailability } from '@gk/core';
import { Button } from '@gk/ui';
import { addToCartAction } from '@/app/actions/cart';
import { format, t } from '@/lib/i18n';
import { flyToCart } from '@/lib/fx';
import { openCartDrawer } from './cart-drawer';

type Props = {
  skuId: string | null;
  availability: ItemAvailability | undefined;
  pincode: string | null;
  /** Kit components the customer removed. */
  deselected?: readonly string[];
  /** Shelf price shown to the customer (for the cart's "price updated" note). */
  seenPricePaise?: number | null;
  disabled?: boolean;
  /** The shopper chose "collect from a store": start on pickup when a store has it. */
  preferPickup?: boolean;
};

/**
 * Add to cart with a fulfilment choice: delivery or pickup at one of the stores that has it.
 * Sends ids and choices only; the cart re-prices and re-checks everything on the server.
 */
export function AddToCart({
  skuId,
  availability,
  pincode,
  deselected = [],
  seenPricePaise,
  disabled,
  preferPickup,
}: Props) {
  const [state, action, pending] = useActionState(addToCartAction, null);
  const formRef = useRef<HTMLFormElement>(null);
  const pickups = availability?.pickupLocations ?? [];
  const canDeliver = !pincode || (availability?.deliveryOptions.length ?? 0) > 0;
  const [choice, setChoice] = useState<string>(
    pickups[0] && (preferPickup || !canDeliver) ? `pickup:${pickups[0].locationId}` : 'delivery',
  );
  const unavailable = !!pincode && !!availability && !availability.serviceable;
  const max = Math.max(1, Math.min(99, availability?.maxQuantity || 99));
  // Slide the cart in after each successful add (state.at changes every time).
  useEffect(() => {
    if (!state?.ok) return;
    flyToCart(formRef.current);
    const id = window.setTimeout(openCartDrawer, 650);
    return () => window.clearTimeout(id);
  }, [state]);

  return (
    <form ref={formRef} action={action} className="space-y-3" data-testid="add-to-cart">
      <input type="hidden" name="skuId" value={skuId ?? ''} />
      <input type="hidden" name="deselected" value={deselected.join(',')} />
      {seenPricePaise ? <input type="hidden" name="seenPricePaise" value={seenPricePaise} /> : null}
      {pickups.length > 0 && (
        <fieldset className="space-y-1 text-sm">
          <legend className="mb-1 font-medium">{t.cart.howToGet}</legend>
          {canDeliver && (
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="fulfilment"
                value="delivery"
                checked={choice === 'delivery'}
                onChange={() => setChoice('delivery')}
              />
              {t.catalog.deliverToMe}
            </label>
          )}
          {pickups.map((p) => (
            <label key={p.locationId} className="flex items-center gap-2">
              <input
                type="radio"
                name="fulfilment"
                value={`pickup:${p.locationId}`}
                checked={choice === `pickup:${p.locationId}`}
                onChange={() => setChoice(`pickup:${p.locationId}`)}
              />
              {format(t.catalog.pickupHere, { name: p.schoolName ?? p.name })}
            </label>
          ))}
        </fieldset>
      )}
      {pickups.length === 0 && <input type="hidden" name="fulfilment" value="delivery" />}
      <div className="flex items-end gap-2">
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t.cart.quantity}</span>
          <input
            name="quantity"
            type="number"
            min={1}
            max={max}
            defaultValue={1}
            className="h-11 w-20 rounded-md border border-ink-300 px-2"
          />
        </label>
        <Button size="lg" type="submit" disabled={disabled || !skuId || unavailable || pending}>
          {t.catalog.addToCart}
        </Button>
      </div>
      {state && (
        <p
          role="status"
          data-testid="cart-status"
          className={`text-sm ${state.ok ? 'text-success' : 'text-danger'}`}
        >
          {state.message}{' '}
          {state.ok && (
            <Link href="/cart" className="font-medium text-brand-700 underline">
              {t.cart.viewCart}
            </Link>
          )}
        </p>
      )}
    </form>
  );
}
