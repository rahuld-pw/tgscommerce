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
} from '@/app/actions/location';

type Props = {
  label: string;
  hasLocation: boolean;
  prefillPincode: string;
  suggestedPlace: string | null;
  messages: Messages['location'];
};

/**
 * Location picker (SPEC §4): geolocation only on an explicit tap; pincode entry as the
 * always-available fallback; IP hint only pre-fills the field.
 */
export function LocationPicker({
  label,
  hasLocation,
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
        className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors ${hasLocation ? 'border-ink-300 bg-white text-ink-700 hover:border-brand-500' : 'border-brand-300 bg-brand-50 font-medium text-brand-700 hover:bg-brand-100'}`}
        data-testid="location-chip"
        aria-haspopup="dialog"
      >
        <span aria-hidden>📍</span>
        <span className="max-w-[16rem] truncate">{label}</span>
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
