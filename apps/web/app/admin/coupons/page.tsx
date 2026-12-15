import Link from 'next/link';
import type { Route } from 'next';
import { adminCoupons } from '@gk/core';
import { Badge, buttonVariants } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { istText as dateTime } from '@/lib/pricing-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function CouponsPage() {
  const { ctx } = await pageAdmin();
  const rows = await adminCoupons(ctx);
  const a = t.pricing.admin;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{a.coupons}</h1>
        <Link href="/admin/coupons/new" className={buttonVariants({ size: 'sm' })}>
          {a.newCoupon}
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm" data-testid="coupon-table">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1">{a.code}</th>
              <th>{a.type}</th>
              <th>{a.minOrder}</th>
              <th>{a.window}</th>
              <th>{a.used}</th>
              <th>{a.given}</th>
              <th>{t.admin.status}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const expired = c.expired;
              return (
                <tr key={c.id} className="border-t border-ink-100">
                  <td className="py-2">
                    <Link
                      href={`/admin/coupons/${c.id}` as Route}
                      className="font-mono font-medium hover:underline"
                    >
                      {c.code}
                    </Link>
                    {c.description && <p className="text-xs text-ink-500">{c.description}</p>}
                  </td>
                  <td>
                    {c.type === 'percent'
                      ? `${c.value / 100}%${c.maxDiscountPaise ? ` (max ${formatInr(c.maxDiscountPaise)})` : ''}`
                      : c.type === 'flat'
                        ? formatInr(c.value)
                        : a.freeShipping}
                  </td>
                  <td>{c.minOrderPaise ? formatInr(c.minOrderPaise) : '—'}</td>
                  <td className="whitespace-nowrap">
                    {dateTime(c.startsAt)} → {c.endsAt ? dateTime(c.endsAt) : '∞'}
                  </td>
                  <td>
                    {c.confirmed}
                    {c.usageLimit ? ` / ${c.usageLimit}` : ''}
                    {c.reserved > 0 && (
                      <span className="text-xs text-ink-500">
                        {' '}
                        (+{c.reserved} {a.reserved})
                      </span>
                    )}
                  </td>
                  <td>{formatInr(c.discountGivenPaise)}</td>
                  <td>
                    <Badge tone={!c.active ? 'warning' : expired ? 'neutral' : 'success'}>
                      {!c.active ? a.state.inactive : expired ? a.state.ended : t.admin.active}
                    </Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
