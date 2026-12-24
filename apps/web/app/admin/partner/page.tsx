import { adminSchools, partnerDashboard } from '@gk/core';
import { Card } from '@gk/ui';
import { PartnerDashboardView, RangeForm } from '@/components/growth/partner-dashboard';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { partnerParams } from '@/server/partner';
import { classesReady } from '@/server/classes';

/** Admins see any school's partner dashboard, as the school would. */
export default async function AdminPartnerPage({ searchParams }: PageProps<'/admin/partner'>) {
  await classesReady();
  const { ctx } = await pageAdmin();
  const p = partnerParams(await searchParams);
  const schools = (await adminSchools(ctx)).filter((s) => s.active);
  const schoolId = p.school ?? schools[0]?.id;
  if (!schoolId) return <Card>{t.growth.partner.noSchool}</Card>;
  const data = await partnerDashboard(ctx.db, schoolId, { from: p.from, to: p.to });
  if (!data) return <Card>{t.growth.partner.noSchool}</Card>;
  return (
    <PartnerDashboardView
      data={data}
      rangeForm={
        <RangeForm
          from={p.from}
          to={p.to}
          schoolId={schoolId}
          schools={schools.map((s) => ({ id: s.id, name: s.name }))}
        />
      }
    />
  );
}
