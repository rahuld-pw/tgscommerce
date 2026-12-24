import Link from 'next/link';
import { notFound } from 'next/navigation';
import { helpDetail } from '@gk/core';
import { StaffThread } from '@/components/help/staff-thread';
import { t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

export default async function StoreHelpRequestPage({
  params,
}: PageProps<'/store/[loc]/help/[id]'>) {
  const { loc, id } = await params;
  const { ctx } = await pageStore();
  const r = await orNotFound(helpDetail(ctx, id));
  if (r.locationId !== loc) notFound();
  return (
    <div className="space-y-4">
      <Link href={`/store/${loc}/help`} className="text-sm text-brand-700 underline">
        ← {t.help.staff.back}
      </Link>
      <h1 className="text-2xl font-semibold">{t.help.topics[r.topic]}</h1>
      <StaffThread panel="store" r={r} />
    </div>
  );
}
