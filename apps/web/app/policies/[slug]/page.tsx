import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CustomPolicy } from '@/components/legal-page';
import { t } from '@/lib/i18n';
import { siteContent } from '@/server/legal';

export const dynamic = 'force-dynamic';

const PAGES = { shipping: 'shipping', returns: 'returns' } as const;
type Slug = keyof typeof PAGES;
const isSlug = (s: string): s is Slug => s in PAGES;

export async function generateMetadata({
  params,
}: PageProps<'/policies/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  return { title: isSlug(slug) ? t.content.policyTitles[slug] : t.legal.privacyTitle };
}

/** Shipping and returns policies: shown only once an admin has written them (D-113). */
export default async function PolicyPage({ params }: PageProps<'/policies/[slug]'>) {
  const { slug } = await params;
  if (!isSlug(slug)) notFound();
  const policy = (await siteContent()).policies[slug];
  if (!policy.body) notFound();
  return (
    <CustomPolicy
      title={t.content.policyTitles[slug]}
      body={policy.body}
      updated={policy.updated}
    />
  );
}
