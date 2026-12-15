import Link from 'next/link';
import type { Route } from 'next';
import type { ReorderRow } from '@gk/core';
import { t } from '@/lib/i18n';

export function ReorderTable({
  rows,
  showLocation = false,
  skuHref,
}: {
  rows: ReorderRow[];
  showLocation?: boolean;
  skuHref: (r: ReorderRow) => string;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{t.inventory.noRows}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="reorder-table">
        <thead className="text-left text-ink-500">
          <tr>
            {showLocation && <th className="py-1 pr-3">{t.inventory.location}</th>}
            <th className="py-1 pr-3">{t.inventory.skuCode}</th>
            <th className="pr-3">{t.inventory.item}</th>
            <th className="pr-3 text-right">{t.inventory.available}</th>
            <th className="pr-3 text-right">{t.inventory.inTransit}</th>
            <th className="pr-3 text-right">{t.inventory.reorderLevel}</th>
            <th className="text-right">{t.inventory.suggested}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.locationId}:${r.skuId}`} className="border-t border-ink-100">
              {showLocation && <td className="py-1 pr-3">{r.locationCode}</td>}
              <td className="py-1 pr-3">
                <Link
                  href={skuHref(r) as Route}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {r.skuCode}
                </Link>
              </td>
              <td className="pr-3">
                {r.productName}
                {r.title && r.title !== r.productName ? ` – ${r.title}` : ''}
              </td>
              <td
                className={`pr-3 text-right tabular-nums ${r.available <= 0 ? 'font-semibold text-danger' : ''}`}
              >
                {r.available}
              </td>
              <td className="pr-3 text-right tabular-nums">{r.inTransitIn || ''}</td>
              <td className="pr-3 text-right tabular-nums">{r.reorderLevel}</td>
              <td className="text-right font-semibold tabular-nums">{r.suggestedQty}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
