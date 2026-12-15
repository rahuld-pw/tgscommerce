'use client';

import { useActionState, useState } from 'react';
import { Button } from '@gk/ui';
import {
  type CartActionState,
  type CheckoutActionState,
  saveAddressAction,
  startCheckoutAction,
} from '@/app/actions/cart';
import { t } from '@/lib/i18n';

export function PlaceOrderForm({
  idempotencyKey,
  addressId,
  expectedTotalPaise,
  codAvailable,
  labelPrepaid,
  labelCod,
  disabled,
}: {
  idempotencyKey: string;
  addressId: string | null;
  expectedTotalPaise: number;
  codAvailable: boolean;
  labelPrepaid: string;
  labelCod: string;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState<CheckoutActionState, FormData>(
    startCheckoutAction,
    null,
  );
  const [mode, setMode] = useState<'prepaid' | 'cod'>('prepaid');
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="addressId" value={addressId ?? ''} />
      <input type="hidden" name="expectedTotalPaise" value={expectedTotalPaise} />
      <fieldset className="space-y-1 text-sm">
        <legend className="mb-1 font-semibold">{t.checkout.payment}</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="paymentMode"
            value="prepaid"
            checked={mode === 'prepaid'}
            onChange={() => setMode('prepaid')}
          />
          {t.checkout.payOnline}
        </label>
        {codAvailable && (
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="paymentMode"
              value="cod"
              checked={mode === 'cod'}
              onChange={() => setMode('cod')}
            />
            {t.checkout.cod}
          </label>
        )}
      </fieldset>
      {state && (
        <p role="alert" className="text-sm text-danger" data-testid="checkout-error">
          {state.message}{' '}
          {['cart_changed', 'coupon_invalid', 'price_changed'].includes(state.code) && (
            <a href="/cart" className="underline">
              {t.checkout.review}
            </a>
          )}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={disabled || pending}
        data-testid="place-order"
      >
        {mode === 'cod' ? labelCod : labelPrepaid}
      </Button>
    </form>
  );
}

const STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export function AddressForm({
  defaults,
}: {
  defaults: { name?: string; phone?: string; city?: string; state?: string; pincode?: string };
}) {
  const [state, action, pending] = useActionState<CartActionState, FormData>(
    saveAddressAction,
    null,
  );
  const field = (name: string, label: string, props: Record<string, unknown> = {}) => (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <input name={name} className="h-10 w-full rounded-md border border-ink-300 px-2" {...props} />
    </label>
  );
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" data-testid="address-form">
      {field('name', t.checkout.name, {
        required: true,
        defaultValue: defaults.name,
        autoComplete: 'name',
      })}
      {field('phone', t.checkout.phone, {
        required: true,
        defaultValue: defaults.phone,
        autoComplete: 'tel',
        inputMode: 'tel',
      })}
      <div className="sm:col-span-2">
        {field('line1', t.checkout.line1, { required: true, autoComplete: 'address-line1' })}
      </div>
      {field('line2', t.checkout.line2, { autoComplete: 'address-line2' })}
      {field('landmark', t.checkout.landmark)}
      {field('city', t.checkout.city, {
        required: true,
        defaultValue: defaults.city,
        autoComplete: 'address-level2',
      })}
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{t.checkout.state}</span>
        <select
          name="state"
          defaultValue={defaults.state ?? 'Karnataka'}
          className="h-10 w-full rounded-md border border-ink-300 px-2"
        >
          {STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {field('pincode', t.checkout.pincode, {
        required: true,
        defaultValue: defaults.pincode,
        inputMode: 'numeric',
        pattern: '[1-9][0-9]{5}',
        autoComplete: 'postal-code',
      })}
      <div className="sm:col-span-2">
        {state && !state.ok && <p className="mb-2 text-sm text-danger">{state.message}</p>}
        <Button type="submit" variant="secondary" disabled={pending}>
          {t.checkout.saveAddress}
        </Button>
      </div>
    </form>
  );
}
