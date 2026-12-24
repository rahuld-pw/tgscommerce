import Link from 'next/link';
import type { Route } from 'next';
import {
  canAtLocation,
  DELIVERY_DAYS,
  getDeliveryWindows,
  latePurchaseOrders,
  pendingWriteOffs,
  storeDay,
} from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { saveDeliveryWindowsAction, saveStoreCapacityAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { format, t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

const S = t.growth.store;
const SLOT_OPTIONS = ['', '15', '20', '30', '45', '60', '90', '120'];

const timeIst = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  });

/** The store's day in the peak season (D-129): queue sizes, target and the pickup board. */
export default async function StoreTodayPage({ params }: PageProps<'/store/[loc]/today'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const day = await storeDay(ctx.db, loc);
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  const [windows, waitingWriteOffs, latePos] = await Promise.all([
    manager ? getDeliveryWindows(ctx, loc) : null,
    manager ? pendingWriteOffs(ctx, loc) : 0,
    latePurchaseOrders(ctx, { locationId: loc }),
  ]);
  const D = t.deliverySlots;
  const pct = day.dailyPackTarget
    ? Math.min(100, Math.round((day.packedToday / day.dailyPackTarget) * 100))
    : null;
  const stats = [
    {
      label: S.toPack,
      value: day.toPack,
      href: `/store/${loc}/orders`,
      tone: 'from-amber-500 to-orange-600',
    },
    {
      label: S.ready,
      value: day.ready,
      href: `/store/${loc}/pickup`,
      tone: 'from-brand-500 to-brand-700',
    },
    { label: S.collected, value: day.collectedToday, tone: 'from-emerald-500 to-emerald-700' },
    { label: S.packed, value: day.packedToday, tone: 'from-sky-500 to-indigo-600' },
  ];
  // Group the board by slot time.
  const groups = Map.groupBy(day.board, (b) => b.slotAt ?? '');
  return (
    <div className="space-y-6" data-testid="store-today">
      <h1 className="text-2xl font-semibold">{S.today}</h1>
      {waitingWriteOffs > 0 && (
        <Link
          href={`/store/${loc}/write-offs` as Route}
          data-testid="write-offs-alert"
          className="block rounded-2xl bg-amber-50 p-4 text-sm text-warning ring-1 ring-amber-600/20"
        >
          {format(t.writeOffs.alert, { n: waitingWriteOffs })}
        </Link>
      )}
      {latePos > 0 && (
        <Link
          href={`/store/${loc}/purchase-orders` as Route}
          data-testid="late-po-alert"
          className="block rounded-2xl bg-amber-50 p-4 text-sm text-warning ring-1 ring-amber-600/20"
        >
          {format(t.purchaseOrders.alert, { n: latePos })}
        </Link>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => {
          const body = (
            <div
              className={`rounded-2xl bg-gradient-to-br ${s.tone} p-4 text-white shadow-sm transition hover:shadow-md`}
            >
              <p className="text-xs font-medium text-white/80">{s.label}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">{s.value}</p>
            </div>
          );
          return s.href ? (
            <Link key={s.label} href={s.href as Route}>
              {body}
            </Link>
          ) : (
            <div key={s.label}>{body}</div>
          );
        })}
      </div>
      <Card>
        <p className="mb-2 text-sm font-medium">
          {day.dailyPackTarget ? format(S.target, { n: day.dailyPackTarget }) : S.noTarget}
        </p>
        {pct !== null && (
          <div className="h-3 overflow-hidden rounded-full bg-ink-100" aria-label={`${pct}%`}>
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand-500 to-emerald-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </Card>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className="min-w-0">
          <CardTitle className="mb-1">{S.board}</CardTitle>
          <p className="mb-4 text-xs text-ink-500">{S.boardHint}</p>
          {day.board.length === 0 ? (
            <p className="text-sm text-ink-500">{S.emptyBoard}</p>
          ) : (
            <ol className="space-y-4">
              {[...groups.entries()].map(([slot, rows]) => (
                <li key={slot || 'none'}>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-brand-700">
                    {slot ? timeIst(slot) : S.noSlot} · {rows.length}
                  </p>
                  <ul className="divide-y divide-ink-100 rounded-xl ring-1 ring-ink-200">
                    {rows.map((r) => (
                      <li key={r.shipmentId}>
                        <Link
                          href={`/store/${loc}/orders/${r.shipmentId}` as Route}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-ink-100/50"
                        >
                          <span className="min-w-0 truncate">
                            <span className="font-medium">{r.shipmentNo}</span>{' '}
                            <span className="text-ink-500">{r.customer}</span>
                          </span>
                          <span className="text-xs text-ink-500">
                            {t.orders.shipmentStatus[
                              r.status as keyof typeof t.orders.shipmentStatus
                            ] ?? r.status}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </Card>
        {manager && (
          <Card>
            <CardTitle className="mb-1">{S.capacity}</CardTitle>
            <p className="mb-4 text-xs text-ink-500">{S.capacityHint}</p>
            <AdminForm action={saveStoreCapacityAction.bind(null, loc)}>
              <Grid>
                <Select
                  name="slotMinutes"
                  label={S.slotMinutes}
                  defaultValue={day.slotMinutes ? String(day.slotMinutes) : ''}
                  options={SLOT_OPTIONS.map((v) => ({ value: v, label: v || '—' }))}
                />
                <Field
                  name="slotCapacity"
                  label={S.slotCapacity}
                  defaultValue={day.slotCapacity}
                  inputMode="numeric"
                />
              </Grid>
              <Field
                name="dailyTarget"
                label={S.dailyTarget}
                defaultValue={day.dailyPackTarget}
                inputMode="numeric"
              />
            </AdminForm>
          </Card>
        )}
        {windows && (
          <Card data-testid="delivery-windows">
            <CardTitle className="mb-1">{D.settings}</CardTitle>
            <p className="mb-4 text-xs text-ink-500">{D.settingsHint}</p>
            <AdminForm action={saveDeliveryWindowsAction.bind(null, loc)}>
              <Field
                name="windows"
                label={D.windows}
                hint={D.windowsHint}
                defaultValue={windows.windows.map((w) => `${w.start}-${w.end}`).join(', ')}
              />
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-ink-700">{D.days}</legend>
                <div className="flex flex-wrap gap-3">
                  {DELIVERY_DAYS.map((d) => (
                    <Check
                      key={d}
                      name="days"
                      value={d}
                      label={D.weekdays[d]}
                      defaultChecked={windows.days.includes(d)}
                    />
                  ))}
                </div>
              </fieldset>
              <Field
                name="capacity"
                label={D.capacity}
                defaultValue={windows.capacity}
                inputMode="numeric"
              />
            </AdminForm>
          </Card>
        )}
      </div>
    </div>
  );
}
