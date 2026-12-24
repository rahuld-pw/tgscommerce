import Link from 'next/link';
import { helpDetail } from '@gk/core';
import { StaffThread } from '@/components/help/staff-thread';
import { t } from '@/lib/i18n';
import { orNotFound, pageAdmin } from '@/server/admin-page';

export default async function AdminHelpRequestPage({ params }: PageProps<'/admin/help/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const r = await orNotFound(helpDetail(ctx, id));
  return (
    <div className="space-y-4">
      <Link href="/admin/help" className="text-sm text-brand-700 underline">
        ← {t.help.staff.back}
      </Link>
      <h1 className="text-2xl font-semibold">
        {t.help.topics[r.topic]} · {r.storeName}
      </h1>
      <StaffThread panel="admin" r={r} />
    </div>
  );
}
