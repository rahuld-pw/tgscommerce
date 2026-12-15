import type { OfferBadge } from '@gk/core';
import { cn } from '@gk/ui';
import { discountPct, formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { OfferCountdown } from './offer-countdown';

/**
 * Shelf price. With a live offer: offer price, strike-through MRP (or selling price when it
 * equals MRP), the campaign label ("20% off till 31 Jan") and a countdown in the last 3 days.
 */
export function Price({
  pricePaise,
  mrpPaise,
  offer,
  size = 'md',
  now,
}: {
  pricePaise: number;
  mrpPaise: number;
  offer?: OfferBadge | null;
  size?: 'md' | 'lg';
  /** Render time, for the countdown's first paint. */
  now?: Date;
}) {
  const shown = offer ? offer.pricePaise : pricePaise;
  const strike = mrpPaise > shown ? mrpPaise : pricePaise > shown ? pricePaise : null;
  const pct = strike ? discountPct(shown, strike) : 0;
  return (
    <div className="space-y-0.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn('font-semibold text-ink-900', size === 'lg' ? 'text-2xl' : 'text-base')}
          data-testid="price"
        >
          {formatInr(shown)}
        </span>
        {strike !== null && pct > 0 && (
          <>
            <span className="text-sm text-ink-500 line-through" data-testid="price-strike">
              <span className="sr-only">{t.catalog.mrp} </span>
              {formatInr(strike)}
            </span>
            <span className="text-sm font-medium text-success">
              {format(t.catalog.off, { pct })}
            </span>
          </>
        )}
      </div>
      {offer && (
        <div className="flex flex-wrap items-center gap-x-2">
          {offer.label && (
            <span
              className="rounded bg-brand-50 px-1.5 py-0.5 text-xs font-medium text-brand-700"
              data-testid="offer-label"
            >
              {offer.label}
            </span>
          )}
          {offer.endsAt && (
            <OfferCountdown endsAt={offer.endsAt} initialNow={(now ?? new Date()).toISOString()} />
          )}
        </div>
      )}
    </div>
  );
}
