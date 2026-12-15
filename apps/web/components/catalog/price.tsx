import { discountPct, formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { cn } from '@gk/ui';

export function Price({
  pricePaise,
  mrpPaise,
  size = 'md',
}: {
  pricePaise: number;
  mrpPaise: number;
  size?: 'md' | 'lg';
}) {
  const pct = discountPct(pricePaise, mrpPaise);
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span
        className={cn('font-semibold text-ink-900', size === 'lg' ? 'text-2xl' : 'text-base')}
        data-testid="price"
      >
        {formatInr(pricePaise)}
      </span>
      {pct > 0 && (
        <>
          <span className="text-sm text-ink-500 line-through">
            <span className="sr-only">{t.catalog.mrp} </span>
            {formatInr(mrpPaise)}
          </span>
          <span className="text-sm font-medium text-success">{format(t.catalog.off, { pct })}</span>
        </>
      )}
    </div>
  );
}
