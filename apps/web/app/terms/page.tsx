import type { Metadata } from 'next';
import { isPositiveInt, readSetting, returnWindowDays } from '@gk/core';
import { CustomPolicy, LegalPage } from '@/components/legal-page';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { legalDetails, siteContent } from '@/server/legal';

export const metadata: Metadata = { title: t.legal.termsTitle };
export const dynamic = 'force-dynamic';

/** Date of the built-in draft; an admin-written policy carries its own date (D-113). */
const UPDATED = '16 December 2026';

export default async function TermsPage() {
  const content = await siteContent();
  const custom = content.policies.terms;
  if (custom.body)
    return <CustomPolicy title={t.legal.termsTitle} body={custom.body} updated={custom.updated} />;
  const [pickupDays, returnDays, values] = await Promise.all([
    readSetting(db(), 'pickup_expiry_days', 7, isPositiveInt),
    returnWindowDays(db()),
    legalDetails(),
  ]);
  return (
    <LegalPage
      title={t.legal.termsTitle}
      intro={t.legal.termsIntro}
      sections={t.legal.terms}
      values={{ ...values, pickupDays, returnDays }}
      updated={UPDATED}
    />
  );
}
