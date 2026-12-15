import Link from 'next/link';
import type { Route } from 'next';
import type { ReturnQueueRow } from '@gk/core';
import { Badge } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';

type Source = keyof typeof t.orders.returnSources;
type Status = keyof typeof t.orders.returnStatus;

/** Returns to handle; each links to its shipment, where the actions are. */
export function ReturnsTable({
  rows,
  basePath,
  showLocation = false,
}: {
  rows: ReturnQueueRow[];
  basePath: string;
  showLocation?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{t.fulfilment.none}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="returns-table">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3">{t.fulfilment.returnNo}</th>
            {showLocation && <th className="pr-3">{t.inventory.location}</th>}
            <th className="pr-3">{t.fulfilment.source}</th>
            <th className="pr-3">{t.fulfilment.statusLabel}</th>
            <th className="pr-3 text-right">{t.fulfilment.amount}</th>
            <th>{t.fulfilment.placed}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-ink-100">
              <td className="py-1 pr-3">
                {r.shipmentId ? (
                  <Link
                    href={`${basePath}/${r.shipmentId}` as Route}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {r.returnNo}
                  </Link>
                ) : (
                  r.returnNo
                )}
              </td>
              {showLocation && <td className="pr-3">{r.locationName}</td>}
              <td className="pr-3">{t.orders.returnSources[r.source as Source] ?? r.source}</td>
              <td className="pr-3">
                <Badge>{t.orders.returnStatus[r.status as Status] ?? r.status}</Badge>
              </td>
              <td className="pr-3 text-right tabular-nums">
                {r.refundPaise ? formatInr(r.refundPaise) : '—'}
              </td>
              <td>{dateTime(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
