import Link from 'next/link';
import type { Route } from 'next';
import { adminCampaigns } from '@gk/core';
import { Badge, buttonVariants } from '@gk/ui';
import { tierText } from '@/components/pricing/campaign-calendar';
import { istText as dateTime } from '@/lib/pricing-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const TONE = { live: 'success', scheduled: 'info', ended: 'neutral', inactive: 'warning' } as const;

export default async function OffersPage() {
  const { ctx } = await pageAdmin();
  const now = new Date();
  const rows = await adminCampaigns(ctx, now);
  const a = t.pricing.admin;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{a.offers}</h1>
        <Link href="/admin/offers/new" className={buttonVariants({ size: 'sm' })}>
          {a.newCampaign}
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm" data-testid="campaign-table">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1">{t.admin.name}</th>
              <th>{t.admin.status}</th>
              <th>{a.current}</th>
              <th>{a.next}</th>
              <th>{a.window}</th>
              <th>{a.priority}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-t border-ink-100">
                <td className="py-2">
                  <Link
                    href={`/admin/offers/${c.id}` as Route}
                    className="font-medium hover:underline"
                  >
                    {c.name}
                  </Link>
                </td>
                <td>
                  <Badge tone={TONE[c.state]}>{a.state[c.state]}</Badge>
                </td>
                <td>{c.currentTier ? (c.currentTier.label ?? tierText(c.currentTier)) : '—'}</td>
                <td>
                  {c.nextTier
                    ? `${c.nextTier.label ?? tierText(c.nextTier)} · ${dateTime(c.nextTier.startsAt)}`
                    : '—'}
                </td>
                <td className="whitespace-nowrap">
                  {c.firstStart ? dateTime(c.firstStart) : '—'} →{' '}
                  {c.lastEnd ? dateTime(c.lastEnd) : '∞'}
                </td>
                <td>{c.priority}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
