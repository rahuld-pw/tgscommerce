import Link from 'next/link';
import type { Route } from 'next';
import { type FulfilmentRow, windowLabel } from '@gk/core';
import { Badge } from '@gk/ui';
import { shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { shipmentTone } from '@/lib/fulfilment-format';

/** Order queue rows (store panel and admin). */
export function ShipmentTable({
  rows,
  basePath,
  showLocation = false,
}: {
  rows: FulfilmentRow[];
  basePath: string;
  showLocation?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{t.fulfilment.none}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="shipment-table">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3">#</th>
            {showLocation && <th className="pr-3">{t.inventory.location}</th>}
            <th className="pr-3">{t.fulfilment.customer}</th>
            <th className="pr-3">{t.fulfilment.statusLabel}</th>
            <th className="pr-3 text-right">{t.fulfilment.items}</th>
            <th className="pr-3">{t.fulfilment.agent}</th>
            <th>{t.fulfilment.placed}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-ink-100 align-top" data-testid="shipment-row">
              <td className="py-1 pr-3">
                <Link
                  href={`${basePath}/${r.id}` as Route}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {r.shipmentNo}
                </Link>
                <span className="block text-xs text-ink-500">
                  {t.fulfilment.modes[r.mode]}
                  {r.paymentMode === 'cod' ? ' · COD' : ''}
                  {r.openBox ? ' · open box' : ''}
                </span>
              </td>
              {showLocation && <td className="pr-3">{r.locationName}</td>}
              <td className="pr-3">
                {r.customerName}
                {r.customerPhone && (
                  <span className="block text-xs text-ink-500">{r.customerPhone}</span>
                )}
              </td>
              <td className="pr-3">
                <Badge tone={shipmentTone(r.status)}>{t.orders.shipmentStatus[r.status]}</Badge>
                {r.collectBy && r.status === 'ready_for_pickup' && (
                  <span className="block text-xs text-ink-500">
                    {format(t.fulfilment.collectBy, { date: shortDate(r.collectBy) })}
                  </span>
                )}
                {r.rescheduledFor && r.status === 'rescheduled' && (
                  <span className="block text-xs text-ink-500">{shortDate(r.rescheduledFor)}</span>
                )}
                {(() => {
                  const w = windowLabel(r.deliverySlotStart, r.deliverySlotEnd);
                  return w ? (
                    <span className="block text-xs text-ink-500" data-testid="delivery-window">
                      {shortDate(w.date)} · {w.time}
                    </span>
                  ) : null;
                })()}
              </td>
              <td className="pr-3 text-right tabular-nums">{r.itemCount}</td>
              <td className="pr-3">
                {r.mode === 'own_delivery' ? (r.agentName ?? t.fulfilment.noAgent) : '—'}
              </td>
              <td>{dateTime(r.placedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
