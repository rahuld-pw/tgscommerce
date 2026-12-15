'use client';

import { useEffect, useState } from 'react';
import { offerEndsText } from '@/lib/pricing-format';

/** Ticks once a minute so "Ends in 3h 12m" stays right while the page is open. */
export function OfferCountdown({ endsAt, initialNow }: { endsAt: string; initialNow: string }) {
  const [now, setNow] = useState(() => new Date(initialNow));
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const text = offerEndsText(endsAt, now);
  return text ? (
    <span className="text-xs font-medium text-warning" data-testid="offer-countdown">
      {text}
    </span>
  ) : null;
}
