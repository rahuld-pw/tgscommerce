import type { Route } from 'next';
import Link from 'next/link';
import { listMessageCampaigns } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { dateTime } from '@/lib/inventory-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const C = t.campaigns;
const TONE = {
  draft: 'neutral',
  scheduled: 'info',
  sending: 'warning',
  sent: 'success',
  cancelled: 'neutral',
} as const;

/** Campaigns to groups of customers (D-189). */
export default async function CampaignsPage() {
  const { ctx } = await pageAdmin();
  const rows = await listMessageCampaigns(ctx);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{C.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-ink-500">{C.hint}</p>
        </div>
        <Link
          href={'/admin/campaigns/new' as Route}
          className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {C.new}
        </Link>
      </div>
      <Card>
        {rows.length === 0 ? (
          <p className="text-sm text-ink-500">{C.none}</p>
        ) : (
          <table className="w-full text-sm" data-testid="campaign-list">
            <thead>
              <tr>
                <th className="text-left">{C.name}</th>
                <th className="text-left">{C.status.draft}</th>
                <th className="text-left">{C.when}</th>
                <th className="text-right">{C.recipients}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link
                      href={`/admin/campaigns/${r.id}` as Route}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {r.name}
                    </Link>
                  </td>
                  <td>
                    <Badge tone={TONE[r.status]}>{C.status[r.status]}</Badge>
                  </td>
                  <td className="text-ink-700">
                    {r.sentAt ? dateTime(r.sentAt) : r.scheduledAt ? dateTime(r.scheduledAt) : '—'}
                  </td>
                  <td className="text-right tabular-nums">{r.recipients}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
