'use client';

import { useEffect, useRef, useState } from 'react';
import { PinIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';

const P = t.addresses.pin;
type Pin = { lat: number; lng: number; accuracy?: number };

/**
 * "Use my current location" for an address (D-203): the browser's position becomes the address's
 * map pin, so the delivery person can navigate straight to the door. Optional, and removable.
 */
export function AddressPinField({ lat, lng }: { lat?: number | null; lng?: number | null }) {
  const saved = typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null;
  const savedKey = saved ? `${saved.lat},${saved.lng}` : '';
  const [pin, setPin] = useState<Pin | null>(saved);
  const [state, setState] = useState<'idle' | 'asking' | 'denied' | 'unsupported'>('idle');
  // Follow the saved pin when it changes after a save.
  const [seenKey, setSeenKey] = useState(savedKey);
  if (seenKey !== savedKey) {
    setSeenKey(savedKey);
    setPin(saved);
  }
  // Start again when the form resets after a save (React resets forms after an action).
  const box = useRef<HTMLDivElement>(null);
  const savedRef = useRef(saved);
  useEffect(() => {
    savedRef.current = saved;
  });
  useEffect(() => {
    const form = box.current?.closest('form');
    if (!form) return;
    const onReset = () => {
      setPin(savedRef.current);
      setState('idle');
    };
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, []);
  const ask = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator))
      return setState('unsupported');
    setState('asking');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPin({
          lat: Number(p.coords.latitude.toFixed(6)),
          lng: Number(p.coords.longitude.toFixed(6)),
          accuracy: Math.round(p.coords.accuracy),
        });
        setState('idle');
      },
      () => setState('denied'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };
  return (
    <div
      ref={box}
      className="space-y-1.5 rounded-xl bg-ink-50 p-3 text-sm sm:col-span-2"
      data-testid="address-pin"
    >
      <input type="hidden" name="lat" value={pin?.lat ?? ''} />
      <input type="hidden" name="lng" value={pin?.lng ?? ''} />
      <p className="flex items-center gap-1.5 font-medium text-ink-900">
        <PinIcon className="size-4 text-brand-700" />
        {P.title}
      </p>
      {pin ? (
        <>
          <p className="text-success" data-testid="pin-saved">
            {pin.accuracy ? format(P.setAccuracy, { m: pin.accuracy }) : P.set}
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              className="text-brand-700 underline"
              href={`https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              {P.view}
            </a>
            <button type="button" className="text-brand-700 underline" onClick={ask}>
              {P.again}
            </button>
            <button type="button" className="text-danger underline" onClick={() => setPin(null)}>
              {P.remove}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-ink-500">{P.hint}</p>
          <button
            type="button"
            onClick={ask}
            disabled={state === 'asking'}
            className="font-semibold text-brand-700 underline disabled:opacity-60"
          >
            {state === 'asking' ? P.asking : P.use}
          </button>
          {state === 'denied' && <p className="text-danger">{P.denied}</p>}
          {state === 'unsupported' && <p className="text-danger">{P.unsupported}</p>}
        </>
      )}
    </div>
  );
}
