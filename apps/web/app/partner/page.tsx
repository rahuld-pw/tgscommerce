import type { Metadata } from 'next';
import { isAdmin, partnerSchoolIds } from '@gk/auth/roles';
import {
  adminSchools,
  getSeason,
  listShareLinks,
  partnerDashboard,
  schoolNames,
  seasonProgress,
} from '@gk/core';
import { CardTitle } from '@gk/ui';
import { SeasonProgressTable } from '@/components/season/season-progress';
import { ShareListsCard } from '@/components/growth/share-lists-card';
import { siteBrand } from '@/server/brand';
import { env } from '@/server/env';
import { Card } from '@gk/ui';
import { PartnerDashboardView, RangeForm } from '@/components/growth/partner-dashboard';
import { t } from '@/lib/i18n';
import { requirePanel } from '@/server/auth';
import { db } from '@/server/db';
import { partnerParams } from '@/server/partner';
import { adminContext } from '@/server/services';
import { classesReady } from '@/server/classes';

export const metadata: Metadata = { title: t.growth.partner.title, robots: { index: false } };

/**
 * A school's own view (D-132). Partners only see the schools they are linked to; the
 * dashboard holds totals only, so it reads with the owner connection after this check.
 */
export default async function PartnerPage({ searchParams }: PageProps<'/partner'>) {
  await classesReady();
  const user = await requirePanel('partner', '/partner');
  const p = partnerParams(await searchParams);
  const admin = isAdmin(user);
  const allowed = admin ? null : partnerSchoolIds(user);
  const schools = admin
    ? (await adminSchools(await adminContext(user))).map((s) => ({ id: s.id, name: s.name }))
    : null;
  const choices = allowed ?? schools?.map((s) => s.id) ?? [];
  const schoolId = p.school && choices.includes(p.school) ? p.school : choices[0];
  if (!schoolId) return <Card>{t.growth.partner.noSchool}</Card>;
  const data = await partnerDashboard(db(), schoolId, { from: p.from, to: p.to });
  if (!data) return <Card>{t.growth.partner.noSchool}</Card>;
  const names = schools ?? (await schoolNames(db(), allowed ?? []));
  const links = await listShareLinks(db(), {
    schoolId,
    appUrl: env().APP_URL,
    shop: (await siteBrand()).name,
  });
  const progress = await seasonProgress(db(), schoolId, await getSeason(db()));
  const schoolLabel = names.find((n) => n.id === schoolId)?.name ?? '';
  return (
    <div className="space-y-6">
      <PartnerDashboardView
        data={data}
        rangeForm={<RangeForm from={p.from} to={p.to} schoolId={schoolId} schools={names} />}
      />
      <Card data-testid="partner-season">
        <CardTitle>{t.season.admin.progress}</CardTitle>
        <p className="mt-1 mb-3 text-xs text-ink-500">{t.season.admin.progressHint}</p>
        <SeasonProgressTable progress={progress} schoolName={schoolLabel} />
      </Card>
      <ShareListsCard links={links} />
    </div>
  );
}
