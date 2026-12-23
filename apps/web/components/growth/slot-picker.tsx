'use client';

import { useActionState, useMemo, useState } from 'react';
import type { SlotPlan } from '@gk/core';
import { Button } from '@gk/ui';
import { bookDeliverySlotAction, bookSlotAction, type GrowthState } from '@/app/actions/growth';
import { format, t } from '@/lib/i18n';

const PICKUP = t.growth.slots;
const DELIVERY = {
  ...PICKUP,
  title: t.deliverySlots.title,
  hint: t.deliverySlots.hint,
  booked: t.deliverySlots.booked,
  change: t.deliverySlots.change,
  none: t.deliverySlots.none,
};

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Pickup time chooser (D-129): days as tabs, times as chips with what is left. */
export function SlotPicker({
  plan,
  shipmentId,
  orderNo,
  kind = 'pickup',
}: {
  plan: SlotPlan;
  shipmentId: string;
  orderNo: string;
  /** Delivery windows (D-165) use the same picker; `time` is then the window. */
  kind?: 'pickup' | 'delivery';
}) {
  const S = kind === 'delivery' ? DELIVERY : PICKUP;
  const bookedSlot = plan.slots.find((x) => x.startsAt === plan.bookedAt);
  const bookedLabel = plan.bookedAt
    ? kind === 'delivery' && bookedSlot
      ? `${dayLabel(bookedSlot.date)}, ${bookedSlot.time}`
      : when(plan.bookedAt)
    : '';
  const days = useMemo(() => [...new Set(plan.slots.map((s) => s.date))], [plan.slots]);
  const [day, setDay] = useState(days[0] ?? '');
  const [open, setOpen] = useState(!plan.bookedAt);
  const [chosen, setChosen] = useState<string | null>(plan.bookedAt);
  const [state, action, pending] = useActionState<GrowthState, FormData>(
    (kind === 'delivery' ? bookDeliverySlotAction : bookSlotAction).bind(null, shipmentId, orderNo),
    null,
  );
  if (!plan.enabled) return null;
  return (
    <div
      className="space-y-3 rounded-3xl bg-canvas p-4 ring-1 ring-ink-300/50"
      data-testid={kind === 'delivery' ? 'delivery-slot-picker' : 'slot-picker'}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          {plan.bookedAt ? format(S.booked, { when: bookedLabel }) : S.title}
        </p>
        {plan.bookedAt && !open && (
          <button
            type="button"
            className="text-sm font-medium text-brand-700 hover:underline"
            onClick={() => setOpen(true)}
          >
            {S.change}
          </button>
        )}
      </div>
      {open && (
        <>
          <p className="text-xs text-ink-500">{S.hint}</p>
          {plan.slots.length === 0 ? (
            <p className="text-sm text-ink-500">{S.none}</p>
          ) : (
            <form action={action} className="space-y-3">
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist">
                {days.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="tab"
                    aria-selected={d === day}
                    onClick={() => setDay(d)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      d === day ? 'bg-ink-900 text-white' : 'bg-white ring-1 ring-ink-300'
                    }`}
                  >
                    {dayLabel(d)}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {plan.slots
                  .filter((s) => s.date === day)
                  .map((s) => {
                    const full = s.remaining === 0 && s.startsAt !== plan.bookedAt;
                    const on = chosen === s.startsAt;
                    return (
                      <label
                        key={s.startsAt}
                        className={`flex cursor-pointer flex-col items-center rounded-xl px-2 py-2 text-sm transition ${
                          full
                            ? 'cursor-not-allowed bg-ink-100 text-ink-500 line-through'
                            : on
                              ? 'bg-brand-600 text-white shadow-sm'
                              : 'bg-white ring-1 ring-ink-300 hover:ring-brand-500'
                        }`}
                      >
                        <input
                          type="radio"
                          name="startsAt"
                          value={s.startsAt}
                          disabled={full}
                          checked={on}
                          onChange={() => setChosen(s.startsAt)}
                          className="sr-only"
                        />
                        <span className="font-semibold tabular-nums">{s.time}</span>
                        <span className={`text-[11px] ${on ? 'text-white/80' : 'text-ink-500'}`}>
                          {full ? S.full : format(S.left, { n: s.remaining })}
                        </span>
                      </label>
                    );
                  })}
              </div>
              <div className="flex items-center gap-3">
                <Button type="submit" size="sm" disabled={pending || !chosen}>
                  {S.book}
                </Button>
                {state && (
                  <p
                    role="status"
                    className={`text-sm ${state.ok ? 'text-success' : 'text-danger'}`}
                  >
                    {state.message}
                  </p>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
