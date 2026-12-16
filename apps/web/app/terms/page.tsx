import type { Metadata } from 'next';
import { isPositiveInt, readSetting, returnWindowDays } from '@gk/core';
import { LegalPage } from '@/components/legal-page';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { legalDetails } from '@/server/legal';

export const metadata: Metadata = { title: t.legal.termsTitle };
export const dynamic = 'force-dynamic';

/** Date of the current text; change it with every material edit. */
const UPDATED = '16 December 2026';

export default async function TermsPage() {
  const [pickupDays, returnDays] = await Promise.all([
    readSetting(db(), 'pickup_expiry_days', 7, isPositiveInt),
    returnWindowDays(db()),
  ]);
  return (
    <LegalPage
      title={t.legal.termsTitle}
      intro={t.legal.termsIntro}
      sections={t.legal.terms}
      values={{ ...legalDetails(), pickupDays, returnDays }}
      updated={UPDATED}
    />
  );
}
