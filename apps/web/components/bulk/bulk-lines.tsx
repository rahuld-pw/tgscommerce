import type { BulkQuoteView } from '@gk/core';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const B = t.bulk;
export const BULK_TONE = {
  requested: 'info',
  quoted: 'brand',
  accepted: 'success',
  declined: 'neutral',
  expired: 'neutral',
  cancelled: 'neutral',
} as const;

/** The quote's lines and totals, as the institution sees them (D-180). */
export function BulkLines({ q }: { q: BulkQuoteView }) {
  const saving = q.totals ? q.shelfTotalPaise - q.totals.totalPaise : 0;
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="bulk-quote-lines">
          <thead>
            <tr className="text-left text-ink-500">
              <th className="py-1">{B.item}</th>
              <th className="text-right">{B.qty}</th>
              <th className="text-right">{B.shelf}</th>
              <th className="text-right">{B.price}</th>
              <th className="text-right">{B.lineTotal}</th>
            </tr>
          </thead>
          <tbody>
            {q.lines.map((l) => (
              <tr key={l.id} className="border-t border-ink-100">
                <td className="py-2">
                  <span className="font-medium">{l.productName}</span>
                  <span className="block text-xs text-ink-500">
                    {l.title} · {l.skuCode}
                  </span>
                </td>
                <td className="text-right">{l.quantity}</td>
                <td className="text-right">{formatInr(l.shelfPricePaise)}</td>
                <td className="text-right">
                  {l.unitPricePaise != null ? formatInr(l.unitPricePaise) : '—'}
                </td>
                <td className="text-right">
                  {l.lineTotalPaise != null ? formatInr(l.lineTotalPaise) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {q.totals && (
        <dl className="ml-auto max-w-xs space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>{B.taxable}</dt>
            <dd>{formatInr(q.totals.taxablePaise)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{B.tax}</dt>
            <dd>{formatInr(q.totals.taxPaise)}</dd>
          </div>
          <div className="flex justify-between font-semibold">
            <dt>{B.total}</dt>
            <dd data-testid="bulk-total">{formatInr(q.totals.totalPaise)}</dd>
          </div>
          {saving > 0 && (
            <p className="text-right text-success">
              {format(B.saving, { amount: formatInr(saving) })}
            </p>
          )}
        </dl>
      )}
    </div>
  );
}
