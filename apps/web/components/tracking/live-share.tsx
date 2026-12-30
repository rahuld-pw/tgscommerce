'use client';

import { useEffect, useRef, useState } from 'react';
import { backgroundFetch } from '@/lib/background-fetch';
import { format, t } from '@/lib/i18n';

/** How often the position goes to the server while the page is open. */
const SEND_MS = 20_000;
type State = 'starting' | 'on' | 'denied' | 'unsupported' | 'ended';

/**
 * Live tracking for the delivery person (D-205): while this drop is out for delivery and the
 * page is open, the browser's position goes to the server every 20 s. Pausing stops it; the
 * server answers 409 once the drop is no longer out, which ends sharing here too.
 */
export function LiveShare({ shipmentId }: { shipmentId: string }) {
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState<State>('starting');
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const latest = useRef<GeolocationPosition | null>(null);
  const ended = useRef(false);

  useEffect(() => {
    if (paused || ended.current) return;
    if (!('geolocation' in navigator)) {
      const id = window.setTimeout(() => setState('unsupported'));
      return () => window.clearTimeout(id);
    }
    let stopped = false;
    let lastSent = 0;
    let watch = -1;
    const stop = () => {
      stopped = true;
      if (watch >= 0) navigator.geolocation.clearWatch(watch);
      window.clearInterval(timer);
    };
    const send = async () => {
      const p = latest.current;
      if (!p || stopped) return;
      lastSent = Date.now();
      try {
        const res = await backgroundFetch(`/api/v1/shipments/${shipmentId}/position`, {
          method: 'POST',
          body: JSON.stringify({
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            accuracyM: p.coords.accuracy,
            recordedAt: new Date(p.timestamp).toISOString(),
          }),
        });
        if (res.status === 409) {
          stop();
          ended.current = true;
          setState('ended');
        } else if (res.ok) setSentAt(new Date());
      } catch {
        // Offline for a moment: the next tick tries again.
      }
    };
    watch = navigator.geolocation.watchPosition(
      (p) => {
        latest.current = p;
        setState('on');
        if (Date.now() - lastSent > SEND_MS) void send();
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          stop();
          setState('denied');
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    const timer = window.setInterval(() => void send(), SEND_MS);
    return stop;
  }, [paused, shipmentId]);

  const L = t.agent.live;
  const on = !paused && state === 'on';
  const message =
    state === 'denied'
      ? L.denied
      : state === 'unsupported'
        ? L.unsupported
        : state === 'ended'
          ? L.ended
          : paused
            ? L.paused
            : L.sharing;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-canvas px-4 py-3 text-sm ring-1 ring-ink-300/50"
      data-testid="live-share"
      data-state={paused ? 'paused' : state}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden
          className={`mt-1.5 size-2.5 shrink-0 rounded-full ${on ? 'animate-pulse bg-success' : 'bg-ink-300'}`}
        />
        <p className="text-ink-700">
          <span className="block font-semibold text-ink-900">{message}</span>
          {on && (
            <span className="text-xs text-ink-500">
              {sentAt
                ? format(L.lastSent, {
                    time: sentAt.toLocaleTimeString('en-IN', {
                      hour: 'numeric',
                      minute: '2-digit',
                    }),
                  })
                : L.sharingHint}
            </span>
          )}
        </p>
      </div>
      {(state === 'on' || state === 'starting') && (
        <button
          type="button"
          data-no-guard
          onClick={() => setPaused((x) => !x)}
          className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 ring-1 ring-ink-300/60 hover:bg-brand-50"
        >
          {paused ? L.resume : L.pause}
        </button>
      )}
    </div>
  );
}
