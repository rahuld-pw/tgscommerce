import type { OrderDetail } from '@gk/core';
import { CheckIcon } from '@/components/icons';
import { t } from '@/lib/i18n';

type Shipment = OrderDetail['shipmentDetails'][number];
const S = t.orders.steps;

/**
 * How far a shipment has come, as four steps (D-150). End and problem states (cancelled, not
 * collected, returned) get no tracker: the status badge says it. Step labels differ from the
 * status names on purpose, so the badge stays the one place a status is named.
 */
export function stepsFor(
  mode: Shipment['mode'],
  status: Shipment['status'],
): { labels: string[]; reached: number } | null {
  const pickup = mode === 'pickup';
  const labels = pickup
    ? [S.ordered, S.packed, S.ready, S.collected]
    : [S.ordered, S.packed, S.dispatched, S.atDoor];
  const reached: Partial<Record<Shipment['status'], number>> = pickup
    ? {
        awaiting_transfer: 0,
        awaiting_stock: 0,
        confirmed: 0,
        packing: 0,
        ready_for_pickup: 2,
        delivered: 3,
      }
    : {
        awaiting_transfer: 0,
        awaiting_stock: 0,
        confirmed: 0,
        packing: 0,
        ready_to_ship: 1,
        awb_assigned: 1,
        picked_up_by_courier: 2,
        in_transit: 2,
        out_for_delivery: 2,
        delivery_failed: 2,
        rescheduled: 2,
        ndr: 2,
        delivered: 3,
      };
  const r = reached[status];
  return r === undefined ? null : { labels, reached: r };
}

export function ShipmentProgress({ labels, reached }: { labels: string[]; reached: number }) {
  return (
    <ol className="grid grid-cols-4" aria-label={t.orders.progress} data-testid="shipment-progress">
      {labels.map((label, i) => {
        const done = i <= reached;
        const next = i === reached + 1;
        return (
          <li
            key={label}
            className="relative flex flex-col items-center text-center"
            aria-current={next ? 'step' : undefined}
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-3.5 right-1/2 h-1 w-full -translate-y-1/2 rounded-full ${
                  done ? 'bg-brand-500' : 'bg-ink-200'
                }`}
              />
            )}
            <span
              className={`relative z-10 grid size-7 place-items-center rounded-full text-xs font-bold ring-4 ring-white ${
                done
                  ? 'bg-brand-600 text-white'
                  : next
                    ? 'bg-brand-50 text-brand-700 shadow-[inset_0_0_0_2px_var(--color-brand-500)]'
                    : 'bg-ink-100 text-ink-500'
              }`}
            >
              {done ? <CheckIcon className="size-4" /> : i + 1}
            </span>
            <span
              className={`mt-1.5 px-0.5 text-[0.7rem] leading-tight font-semibold sm:text-xs ${
                done || next ? 'text-ink-900' : 'text-ink-500'
              }`}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
