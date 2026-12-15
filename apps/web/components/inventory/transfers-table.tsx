import Link from 'next/link';
import type { Route } from 'next';
import type { TransferRow } from '@gk/core';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { StatusBadge } from './status-badge';

export function TransfersTable({ rows, basePath }: { rows: TransferRow[]; basePath: string }) {
  if (!rows.length) return <p className="text-sm text-ink-500">{t.inventory.noRows}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="transfers-table">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3">#</th>
            <th className="pr-3">{t.inventory.from}</th>
            <th className="pr-3">{t.inventory.to}</th>
            <th className="pr-3 text-right">{t.inventory.units}</th>
            <th className="pr-3">{t.admin.status}</th>
            <th>{t.inventory.when}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-ink-100">
              <td className="py-1 pr-3">
                <Link
                  href={`${basePath}/${r.id}` as Route}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {r.transferNo}
                </Link>
              </td>
              <td className="pr-3">{r.fromCode}</td>
              <td className="pr-3">{r.toCode}</td>
              <td className="pr-3 text-right tabular-nums">
                {r.units} ({r.lines})
              </td>
              <td className="pr-3">
                <StatusBadge status={r.status} />
              </td>
              <td>{dateTime(r.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
