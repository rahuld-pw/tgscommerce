'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition } from 'react';
import type { Messages } from '@gk/i18n';
import { format } from '@gk/i18n';
import { Button, FieldError, Input, Label } from '@gk/ui';
import {
  type LocationActionResult,
  setPincodeAction,
  setPointAction,
  setShopModeAction,
} from '@/app/actions/location';

type Store = {
  locationId: string;
  name: string;
  addressLine: string;
  city: string;
  pincode: string;
};

type Props = {
  /** Set once the shopper has a location. */
  current: { city: string; state: string; pincode: string } | null;
  mode: 'delivery' | 'pickup';
  stores: Store[];
  prefillPincode: string;
  suggestedPlace: string | null;
  messages: Messages['location'];
};

/**
 * Location picker (SPEC §4): geolocation only on an explicit tap; pincode entry as the
 * always-available fallback; IP hint only pre-fills the field.
 */
export function LocationPicker({
  current,
  mode,
  stores,
  prefillPincode,
  suggestedPlace,
  messages: m,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [pincode, setPincode] = useState(prefillPincode);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [pending, start] = useTransition();
  const errId = useId();
  const hasLocation = !!current;
  const pickup = mode === 'pickup' && stores.length > 0;
  const chooseMode = (next: 'delivery' | 'pickup') =>
    start(async () => {
      await setShopModeAction(next);
      router.refresh();
    });

  const errorText = (r: Extract<LocationActionResult, { ok: false }>) =>
    ({
      invalid_pincode: m.invalidPincode,
      unknown_pincode: m.unknownPincode,
      not_found: m.notFound,
      rate_limited: m.tooMany,
      error: m.unavailable,
    })[r.error];

  const done = (r: LocationActionResult) => {
    if (!r.ok) return setError(errorText(r));
    setError(null);
    dialog.current?.close();
    router.refresh();
  };

  const submitPincode = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => done(await setPincodeAction(pincode)));
  };

  const useCurrent = () => {
    if (!('geolocation' in navigator)) return setError(m.unavailable);
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        start(async () => {
          done(await setPointAction(pos.coords.latitude, pos.coords.longitude));
          setLocating(false);
        });
      },
      (err) => {
        setLocating(false);
        setError(err.code === err.PERMISSION_DENIED ? m.denied : m.unavailable);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors ${hasLocation ? 'border-ink-300 bg-white text-ink-700 hover:border-brand-500' : 'border-brand-300 bg-brand-50 font-medium text-brand-700 hover:bg-brand-100'}`}
        data-testid="location-chip"
        aria-haspopup="dialog"
      >
        <span aria-hidden>{pickup ? '🏫' : '📍'}</span>
        {current ? (
          <span className="flex min-w-0 flex-col items-start leading-tight">
            <span className="text-[0.65rem] font-medium tracking-wide text-ink-500 uppercase">
              {pickup ? m.collectLabel : m.deliverLabel}
            </span>
            <span className="max-w-[14rem] truncate font-semibold text-ink-900">
              {format(m.cityPincode, { city: current.city, pincode: current.pincode })}
            </span>
          </span>
        ) : (
          <span className="max-w-[16rem] truncate">{m.choose}</span>
        )}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="loc-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl p-0 shadow-2xl backdrop:bg-ink-900/50 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <div className="space-y-4 p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id="loc-title" className="text-lg font-semibold">
              {m.title}
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label={m.close}
              className="text-ink-500"
            >
              ✕
            </button>
          </div>
          <p className="text-sm text-ink-700">{m.intro}</p>
          {current && (
            <div className="space-y-3 rounded-xl bg-ink-50 p-3 ring-1 ring-ink-100">
              <p className="text-sm" data-testid="location-selected">
                <span className="block text-xs text-ink-500">{m.selected}</span>
                <span className="font-semibold text-ink-900">
                  {current.city}, {current.state}
                </span>{' '}
                · {current.pincode}
              </p>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-semibold text-ink-700">{m.howTitle}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['delivery', m.modeDelivery, m.modeDeliveryHint],
                      ['pickup', m.modePickup, format(m.modePickupHint, { city: current.city })],
                    ] as const
                  ).map(([value, title, hint]) => {
                    const on = value === 'pickup' ? pickup : !pickup;
                    const disabled = pending || (value === 'pickup' && stores.length === 0);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={on}
                        disabled={disabled}
                        onClick={() => !on && chooseMode(value)}
                        data-testid={`mode-${value}`}
                        className={`rounded-xl border p-2.5 text-left text-xs transition-colors disabled:opacity-50 ${on ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-ink-300 bg-white text-ink-700 hover:border-brand-400'}`}
                      >
                        <span className="block text-sm font-semibold">{title}</span>
                        {hint}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              {stores.length === 0 ? (
                <p className="text-xs text-ink-500">{format(m.noStores, { city: current.city })}</p>
              ) : (
                pickup && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-ink-700">
                      {format(m.storesTitle, { city: current.city })}
                    </p>
                    <ul className="space-y-1.5" data-testid="pickup-stores">
                      {stores.map((st) => (
                        <li
                          key={st.locationId}
                          className="rounded-lg bg-white px-3 py-2 text-xs text-ink-700 ring-1 ring-ink-100"
                        >
                          <span className="block font-semibold text-ink-900">{st.name}</span>
                          {st.addressLine}, {st.city} {st.pincode}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              )}
            </div>
          )}
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={useCurrent}
            disabled={locating || pending}
          >
            {locating ? m.locating : m.useCurrent}
          </Button>
          <form onSubmit={submitPincode} className="space-y-2" noValidate>
            <Label htmlFor="loc-pincode">{m.pincodeLabel}</Label>
            {suggestedPlace && (
              <p className="text-xs text-ink-500">
                {format(m.suggested, { place: suggestedPlace })}
              </p>
            )}
            <div className="flex gap-2">
              <Input
                id="loc-pincode"
                name="pincode"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={6}
                placeholder={m.pincodeHint}
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                aria-invalid={!!error}
                aria-describedby={error ? errId : undefined}
              />
              <Button type="submit" disabled={pending}>
                {m.apply}
              </Button>
            </div>
            {error && (
              <div data-testid="location-error">
                <FieldError id={errId}>{error}</FieldError>
              </div>
            )}
          </form>
        </div>
      </dialog>
    </>
  );
}
