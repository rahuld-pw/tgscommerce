import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';
import { t } from '@/lib/i18n';
import { legalDetails } from '@/server/legal';

export const metadata: Metadata = { title: t.legal.privacyTitle };
export const dynamic = 'force-dynamic';

/** Date of the current text; change it with every material edit. */
const UPDATED = '16 December 2026';

export default function PrivacyPage() {
  return (
    <LegalPage
      title={t.legal.privacyTitle}
      intro={t.legal.privacyIntro}
      sections={t.legal.privacy}
      values={legalDetails()}
      updated={UPDATED}
    />
  );
}
