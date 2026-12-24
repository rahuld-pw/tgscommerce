import Link from 'next/link';
import type { PoListRow } from '@gk/core';
import { Badge } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';

const P = t.purchaseOrders;
export const PO_TONE = {
  draft: 'neutral',
  sent: 'info',
  partly_received: 'warning',
  received: 'success',
  cancelled: 'neutral',
} as const;

/** Purchase orders as a table (store and admin, D-178). */
export function PoTable({
  rows,
  hrefBase,
  showStore,
}: {
  rows: PoListRow[];
  /** Detail links: `${hrefBase}/${id}`, or per row with the store when `showStore`. */
  hrefBase: string | ((r: PoListRow) => string);
  showStore?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{P.listNone}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="po-table">
        <thead>
          <tr className="text-left text-ink-500">
            <th className="py-1">{P.po}</th>
            {showStore && <th>{P.store}</th>}
            <th>{P.supplier}</th>
            <th>{P.status}</th>
            <th className="text-right">{P.units}</th>
            <th className="text-right">{P.received}</th>
            <th className="text-right">{P.total}</th>
            <th>{P.expected}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-ink-100">
              <td className="py-2">
                <Link
                  href={
                    (typeof hrefBase === 'string' ? `${hrefBase}/${r.id}` : hrefBase(r)) as never
                  }
                  className="font-medium text-brand-700 hover:underline"
                >
                  {r.poNo}
                </Link>
              </td>
              {showStore && <td>{r.locationName}</td>}
              <td>{r.supplierName}</td>
              <td>
                <Badge tone={PO_TONE[r.status]}>{P.statuses[r.status]}</Badge>
                {r.late && (
                  <Badge tone="danger" className="ml-1">
                    {P.late}
                  </Badge>
                )}
              </td>
              <td className="text-right">{r.orderedUnits}</td>
              <td className="text-right">{r.receivedUnits}</td>
              <td className="text-right">{formatInr(r.totalPaise)}</td>
              <td>{r.expectedOn ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
