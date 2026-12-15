'use client';

import { useState } from 'react';
import { t } from '@/lib/i18n';

/** Hidden lat/lng inputs filled from the browser's location when the agent agrees. */
export function GpsFields() {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [state, setState] = useState<'idle' | 'on' | 'off'>('idle');
  const ask = () => {
    if (!('geolocation' in navigator)) return setState('off');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPos({ lat: p.coords.latitude, lng: p.coords.longitude });
        setState('on');
      },
      () => setState('off'),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };
  return (
    <div className="text-sm">
      <input type="hidden" name="lat" value={pos?.lat ?? ''} />
      <input type="hidden" name="lng" value={pos?.lng ?? ''} />
      {state === 'idle' && (
        <button type="button" onClick={ask} className="text-brand-700 underline">
          {t.agent.useGps}
        </button>
      )}
      {state === 'on' && <span className="text-success">{t.agent.gpsOn}</span>}
      {state === 'off' && <span className="text-ink-500">{t.agent.gpsOff}</span>}
    </div>
  );
}
