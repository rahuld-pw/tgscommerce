import type { Metadata } from 'next';
import { CustomPolicy, LegalPage } from '@/components/legal-page';
import { t } from '@/lib/i18n';
import { legalDetails, siteContent } from '@/server/legal';

export const metadata: Metadata = { title: t.legal.privacyTitle };
export const dynamic = 'force-dynamic';

/** Date of the built-in draft; an admin-written policy carries its own date (D-113). */
const UPDATED = '16 December 2026';

export default async function PrivacyPage() {
  const [content, values] = await Promise.all([siteContent(), legalDetails()]);
  const custom = content.policies.privacy;
  if (custom.body)
    return (
      <CustomPolicy title={t.legal.privacyTitle} body={custom.body} updated={custom.updated} />
    );
  return (
    <LegalPage
      title={t.legal.privacyTitle}
      intro={t.legal.privacyIntro}
      sections={t.legal.privacy}
      values={values}
      updated={UPDATED}
    />
  );
}
