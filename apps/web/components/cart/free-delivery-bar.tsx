import type { FreeDeliveryHint } from '@gk/core';
import { TruckIcon } from '@/components/icons';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

/**
 * "Add ₹120 more for free delivery" with a progress bar (D-153). The amounts come from the server
 * quote (`CartView.freeDelivery`); this only draws them.
 */
export function FreeDeliveryBar({ hint }: { hint: FreeDeliveryHint | null }) {
  if (!hint) return null;
  const pct = Math.min(100, Math.round((hint.merchandisePaise / hint.thresholdPaise) * 100));
  return (
    <div
      className="space-y-2 rounded-2xl bg-gradient-to-br from-accent-50 to-white p-3 text-sm ring-1 ring-accent-100"
      data-testid="free-delivery"
    >
      <p className="flex items-center gap-2 font-semibold text-ink-900">
        <TruckIcon className="size-4 shrink-0 text-accent-600" />
        {format(t.cart.freeDelivery.more, {
          amount: formatInr(hint.remainingPaise),
          fee: formatInr(hint.feePaise),
        })}
      </p>
      <div
        className="h-2 overflow-hidden rounded-full bg-ink-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={t.cart.freeDelivery.label}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent-500 to-brand-500 transition-[width] duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
