import { helpQueue, type HelpStatus, openHelpCount } from '@gk/core';
import { HelpFilter, HelpQueue } from '@/components/help/help-queue';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const STATUSES = ['open', 'answered', 'resolved'] as const;

/** Help requests from every store (D-174). */
export default async function AdminHelpPage({ searchParams }: PageProps<'/admin/help'>) {
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(String(sp.status))
    ? (sp.status as HelpStatus)
    : 'all';
  const { ctx } = await pageAdmin();
  const [rows, waiting] = await Promise.all([helpQueue(ctx, { status }), openHelpCount(ctx, null)]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t.help.staff.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{t.help.staff.intro}</p>
        <p className="mt-1 text-sm font-semibold text-amber-800">
          {format(t.help.staff.waiting, { n: waiting })}
        </p>
      </div>
      <HelpFilter base="/admin/help" current={status} />
      <HelpQueue rows={rows} href={(id) => `/admin/help/${id}`} showStore />
    </div>
  );
}
