import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { listMyOrders } from '@gk/core';
import { Badge } from '@gk/ui';
import { EmptyState, PageHead } from '@/components/account/page-head';
import { BoxIcon, ChevronRightIcon } from '@/components/icons';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { placedText } from '@/lib/order-format';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

export const metadata: Metadata = { title: t.orders.title };

const ORDER_TONE = {
  placed: 'info',
  confirmed: 'info',
  partially_shipped: 'warning',
  shipped: 'warning',
  partially_delivered: 'warning',
  delivered: 'success',
  cancelled: 'neutral',
  returned: 'neutral',
} as const;
export const dynamic = 'force-dynamic';

export default async function MyOrdersPage() {
  const user = await requireUser('/account/orders');
  const orders = await listMyOrders(db(), user.userId, { limit: 50 });
  return (
    <div className="space-y-4">
      <PageHead title={t.orders.title} />
      {orders.length === 0 ? (
        <EmptyState
          icon={BoxIcon}
          text={t.orders.none}
          cta={{ href: '/', label: t.account.browse }}
        />
      ) : (
        <ul className="space-y-3" data-testid="orders">
          {orders.map((o) => (
            <li key={o.id}>
              <Link
                href={`/orders/${o.orderNo}` as Route}
                className="group flex items-center gap-4 rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-300/60 transition hover:-translate-y-0.5 hover:ring-brand-300"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-100 to-accent-100 text-brand-700">
                  <BoxIcon className="size-6" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-display font-extrabold text-ink-900">{o.orderNo}</span>
                    <Badge tone={ORDER_TONE[o.status]}>{t.orders.status[o.status]}</Badge>
                  </span>
                  <span className="mt-0.5 block text-sm text-ink-500">
                    {placedText(o.placedAt)} · {format(t.orders.items, { n: o.itemCount })}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block font-display text-lg font-extrabold text-ink-900 tabular-nums">
                    {formatInr(o.totalPaise)}
                  </span>
                  <ChevronRightIcon className="ml-auto size-4 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
