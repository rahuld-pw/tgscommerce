import { helpQueue, type HelpStatus, openHelpCount } from '@gk/core';
import { HelpFilter, HelpQueue } from '@/components/help/help-queue';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

const STATUSES = ['open', 'answered', 'resolved'] as const;

/** The store's help requests (D-174). */
export default async function StoreHelpPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/help'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(String(sp.status))
    ? (sp.status as HelpStatus)
    : 'all';
  const { ctx } = await pageStore();
  const [rows, waiting] = await Promise.all([
    orNotFound(helpQueue(ctx, { locationId: loc, status })),
    openHelpCount(ctx, loc),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t.help.staff.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{t.help.staff.intro}</p>
        <p className="mt-1 text-sm font-semibold text-amber-800" data-testid="help-waiting">
          {format(t.help.staff.waiting, { n: waiting })}
        </p>
      </div>
      <HelpFilter base={`/store/${loc}/help`} current={status} />
      <HelpQueue rows={rows} href={(id) => `/store/${loc}/help/${id}`} />
    </div>
  );
}
