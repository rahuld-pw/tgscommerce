import Link from 'next/link';
import type { Route } from 'next';
import type { HelpQueueRow } from '@gk/core';
import { dateTime } from '@/lib/inventory-format';
import { t } from '@/lib/i18n';

const H = t.help;

/** The help queue as a table; `href` builds each request's page. */
export function HelpQueue({
  rows,
  href,
  showStore = false,
}: {
  rows: HelpQueueRow[];
  href: (id: string) => string;
  showStore?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{H.staff.none}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="help-queue">
        <thead>
          <tr className="text-left text-ink-500">
            <th className="py-1">{H.staff.request}</th>
            <th>{H.staff.order}</th>
            <th>{H.staff.topic}</th>
            <th>{H.staff.customer}</th>
            {showStore && <th>{H.staff.store}</th>}
            <th>{H.staff.state}</th>
            <th>{H.staff.last}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-ink-100 align-top" data-testid="help-row">
              <td className="py-2">
                <Link href={href(r.id) as Route} className="font-semibold text-brand-700 underline">
                  {r.requestNo}
                </Link>
              </td>
              <td>{r.orderNo}</td>
              <td>{H.topics[r.topic]}</td>
              <td>{r.customer}</td>
              {showStore && <td>{r.storeName}</td>}
              <td>{H.status[r.status]}</td>
              <td className="max-w-sm">
                <span className="line-clamp-2 text-ink-700">{r.lastMessage}</span>
                <span className="block text-xs text-ink-500">{dateTime(r.lastMessageAt)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Status filter links. */
export function HelpFilter({ base, current }: { base: string; current: string }) {
  const opts = [
    ['all', H.staff.all],
    ['open', H.status.open],
    ['answered', H.status.answered],
    ['resolved', H.status.resolved],
  ] as const;
  return (
    <nav className="flex flex-wrap gap-2 text-sm">
      {opts.map(([k, label]) => (
        <Link
          key={k}
          href={(k === 'all' ? base : `${base}?status=${k}`) as Route}
          className={`rounded-full px-3 py-1 ring-1 ${current === k ? 'bg-brand-600 text-white ring-brand-600' : 'ring-ink-300'}`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
