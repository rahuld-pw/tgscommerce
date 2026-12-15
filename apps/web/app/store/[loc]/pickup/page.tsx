import { Card } from '@gk/ui';
import { PickupDesk } from '@/components/fulfilment/pickup-desk';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function PickupDeskPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/pickup'>) {
  const { loc } = await params;
  const sp = await searchParams;
  await pageStore();
  const ref = typeof sp.ref === 'string' ? sp.ref.slice(0, 40) : '';
  return (
    <div className="max-w-lg space-y-4">
      <h1 className="text-2xl font-semibold">{t.fulfilment.verifyTitle}</h1>
      <p className="text-sm text-ink-700">{t.fulfilment.verifyHint}</p>
      <Card>
        <PickupDesk locationId={loc} defaultRef={ref} />
      </Card>
    </div>
  );
}
