import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { listMyOrders } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { placedText } from '@/lib/order-format';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

export const metadata: Metadata = { title: 'My orders' };
export const dynamic = 'force-dynamic';

export default async function MyOrdersPage() {
  const user = await requireUser('/account/orders');
  const orders = await listMyOrders(db(), user.userId, { limit: 50 });
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold">{t.orders.title}</h1>
      {orders.length === 0 ? (
        <Card>
          <p className="text-ink-700">{t.orders.none}</p>
        </Card>
      ) : (
        <ul className="space-y-2" data-testid="orders">
          {orders.map((o) => (
            <li key={o.id}>
              <Link
                href={`/orders/${o.orderNo}` as Route}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink-300 bg-white p-3 hover:border-brand-600"
              >
                <span>
                  <span className="font-medium">{o.orderNo}</span>
                  <span className="block text-sm text-ink-500">
                    {placedText(o.placedAt)} · {format(t.orders.items, { n: o.itemCount })}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone="info">{t.orders.status[o.status]}</Badge>
                  <span className="font-semibold">{formatInr(o.totalPaise)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
