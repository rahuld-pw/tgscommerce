import type { MovementRow } from '@gk/core';
import { t } from '@/lib/i18n';
import { dateTime, movementLabel, signed } from '@/lib/inventory-format';

/** Ledger rows, newest first. On-hand and reserved changes are shown separately. */
export function MovementsTable({
  rows,
  showLocation = false,
  showSku = true,
}: {
  rows: MovementRow[];
  showLocation?: boolean;
  showSku?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{t.inventory.noRows}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="movements-table">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3">{t.inventory.when}</th>
            {showLocation && <th className="pr-3">{t.inventory.location}</th>}
            {showSku && <th className="pr-3">{t.inventory.skuCode}</th>}
            <th className="pr-3">{t.inventory.type}</th>
            <th className="pr-3 text-right">{t.inventory.onHand}</th>
            <th className="pr-3 text-right">{t.inventory.reserved}</th>
            <th className="pr-3">{t.inventory.reason}</th>
            <th>{t.inventory.by}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id} className="border-t border-ink-100 align-top">
              <td className="whitespace-nowrap py-1 pr-3">{dateTime(m.createdAt)}</td>
              {showLocation && <td className="pr-3">{m.locationCode}</td>}
              {showSku && (
                <td className="pr-3">
                  <span className="font-medium">{m.skuCode}</span>
                </td>
              )}
              <td className="pr-3">{movementLabel(m.type)}</td>
              <td
                className={`pr-3 text-right tabular-nums ${m.onHandDelta < 0 ? 'text-danger' : m.onHandDelta > 0 ? 'text-success' : 'text-ink-500'}`}
              >
                {m.onHandDelta ? signed(m.onHandDelta) : '·'}
              </td>
              <td className="pr-3 text-right tabular-nums text-ink-700">
                {m.reservedDelta ? signed(m.reservedDelta) : '·'}
              </td>
              <td className="pr-3 text-ink-700">{m.reason ?? ''}</td>
              <td className="text-ink-500">
                {m.actorName ?? (m.actorType === 'user' ? 'staff' : m.actorType)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
