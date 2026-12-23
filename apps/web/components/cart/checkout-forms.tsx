'use client';

import { useActionState, useState, useTransition } from 'react';
import { Button } from '@gk/ui';
import {
  type CartActionState,
  type CheckoutActionState,
  checkCreditAction,
  type CreditCheckState,
  saveAddressAction,
  startCheckoutAction,
} from '@/app/actions/cart';
import { WalletIcon } from '@/components/icons';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

export function PlaceOrderForm({
  idempotencyKey,
  addressId,
  expectedTotalPaise,
  codAvailable,
  payAtStoreAvailable = false,
  labelPrepaid,
  labelCod,
  labelPayAtStore = labelCod,
  disabled,
}: {
  idempotencyKey: string;
  addressId: string | null;
  expectedTotalPaise: number;
  codAvailable: boolean;
  /** Pay at store (D-134): pickup-only orders, when the admin has switched it on. */
  payAtStoreAvailable?: boolean;
  labelPrepaid: string;
  labelCod: string;
  labelPayAtStore?: string;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState<CheckoutActionState, FormData>(
    startCheckoutAction,
    null,
  );
  const [mode, setMode] = useState<'prepaid' | 'cod' | 'pay_at_store'>('prepaid');
  const option = (value: typeof mode, label: string, hint?: string) => (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition ${
        mode === value
          ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600'
          : 'border-ink-300 hover:border-brand-300'
      }`}
    >
      <input
        type="radio"
        name="paymentMode"
        value={value}
        checked={mode === value}
        onChange={() => setMode(value)}
        className="mt-0.5 accent-brand-700"
      />
      <span>
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-xs text-ink-500">{hint}</span>}
      </span>
    </label>
  );
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="addressId" value={addressId ?? ''} />
      <input type="hidden" name="expectedTotalPaise" value={expectedTotalPaise} />
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 flex items-center gap-1.5 font-semibold text-ink-900">
          <WalletIcon className="size-4 text-brand-600" />
          {t.checkout.payment}
        </legend>
        {option('prepaid', t.checkout.payOnline)}
        {codAvailable && option('cod', t.checkout.cod)}
        {payAtStoreAvailable &&
          option('pay_at_store', t.checkout.payAtStore, t.checkout.payAtStoreHint)}
      </fieldset>
      {mode === 'prepaid' && <CreditField />}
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
        className="h-12 w-full rounded-full shadow-sm"
        disabled={disabled || pending}
        data-testid="place-order"
      >
        {mode === 'cod' ? labelCod : mode === 'pay_at_store' ? labelPayAtStore : labelPrepaid}
      </Button>
    </form>
  );
}

/** Gift card / credit note code, sent with the order; "Check balance" is optional (D-158). */
function CreditField() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<CreditCheckState>(null);
  const [pending, start] = useTransition();
  const C = t.checkout.credit;
  return (
    <div className="space-y-1.5 rounded-2xl border border-dashed border-ink-300 p-3 text-sm">
      <label htmlFor="creditCode" className="block font-medium text-ink-900">
        {C.label}
      </label>
      <div className="flex gap-2">
        <input
          id="creditCode"
          name="creditCode"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setResult(null);
          }}
          placeholder={C.placeholder}
          autoComplete="off"
          spellCheck={false}
          className="h-10 min-w-0 flex-1 rounded-xl border border-ink-300 px-3 font-mono uppercase tracking-wider"
          data-testid="credit-code"
        />
        <Button
          type="button"
          variant="secondary"
          disabled={!code.trim() || pending}
          onClick={() => start(async () => setResult(await checkCreditAction(code)))}
          data-testid="credit-check"
        >
          {C.check}
        </Button>
      </div>
      {result?.ok ? (
        <p className="text-success" data-testid="credit-balance">
          {format(C.balance, { amount: formatInr(result.balancePaise) })}
          {result.schoolName ? ` · ${format(C.school, { school: result.schoolName })}` : ''}
        </p>
      ) : result ? (
        <p className="text-danger" role="alert" data-testid="credit-problem">
          {result.message}
        </p>
      ) : (
        <p className="text-xs text-ink-500">{C.hint}</p>
      )}
    </div>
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
      <input
        name={name}
        className="h-11 w-full rounded-xl border border-ink-300/80 bg-white px-3 focus:border-brand-500"
        {...props}
      />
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
          className="h-11 w-full rounded-xl border border-ink-300/80 bg-white px-3"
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
