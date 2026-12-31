import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { AmbientLight } from '@/components/fx/ambient-light';
import { RevealOnScroll } from '@/components/fx/reveal';
import { CompareTray } from '@/components/catalog/shelf';
import { SpinHost } from '@/components/discover/spin-host';
import { Noto_Sans, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { PwaRegister } from '@/components/pwa/pwa-register';
import { SiteFooter } from '@/components/site-footer';
import { ShopTabs, SiteHeader } from '@/components/site-header';
import { PopupHost } from '@/components/marketing/popup-host';
import { ActivityTracker } from '@/components/activity/activity-tracker';
import { FunnelBeacon } from '@/components/funnel/funnel-beacon';
import { t } from '@/lib/i18n';
import { faviconUrl, savedBrand, siteBrand } from '@/server/brand';
import { env } from '@/server/env';
import { siteSeo } from '@/server/seo';
import './globals.css';

const body = Noto_Sans({
  subsets: ['latin', 'devanagari'],
  variable: '--font-body',
  display: 'swap',
});
const heading = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-heading',
  display: 'swap',
});

/**
 * Page titles use the shop name set at Admin → Site content (D-122); description, keywords,
 * verification codes, indexing and the favicon come from the SEO settings there (D-137).
 */
export async function generateMetadata(): Promise<Metadata> {
  const [brand, saved, seo] = await Promise.all([
    siteBrand(),
    savedBrand().catch(() => null),
    siteSeo(),
  ]);
  const { name } = brand;
  const description = seo.description || t.app.tagline;
  const favicon = saved?.favicon;
  const shareImage = brand.logoUrl ?? '/icons/icon-512.png';
  const verificationOther: Record<string, string> = {};
  if (seo.bingVerification) verificationOther['msvalidate.01'] = seo.bingVerification;
  return {
    metadataBase: new URL(env().APP_URL),
    title: { default: name, template: `%s · ${name}` },
    description,
    keywords: seo.keywords
      ? seo.keywords
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
      : undefined,
    applicationName: name,
    appleWebApp: { capable: true, title: t.pwa.shortName, statusBarStyle: 'default' },
    icons: {
      icon: favicon
        ? [{ url: faviconUrl(favicon.version), type: favicon.type }]
        : [{ url: '/icons/favicon.png', type: 'image/png' }],
      shortcut: favicon ? faviconUrl(favicon.version) : '/icons/favicon.png',
      apple:
        favicon?.type === 'image/png' ? faviconUrl(favicon.version) : '/icons/apple-touch-icon.png',
    },
    formatDetection: { telephone: false },
    openGraph: {
      type: 'website',
      siteName: name,
      locale: 'en_IN',
      title: name,
      description,
      images: [{ url: shareImage }],
    },
    twitter: { card: 'summary', title: name, description, images: [shareImage] },
    robots: seo.allowIndexing
      ? { index: true, follow: true }
      : { index: false, follow: false, googleBot: { index: false, follow: false } },
    verification: {
      google: seo.googleVerification || undefined,
      other: Object.keys(verificationOther).length ? verificationOther : undefined,
    },
  };
}

export const viewport: Viewport = {
  themeColor: '#ea7a12',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${heading.variable}`}>
      <body className="min-h-screen font-sans antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
          {t.common.skipToContent}
        </a>
        <SiteHeader />
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
          {children}
        </main>
        <SiteFooter />
        <ShopTabs />
        <Suspense fallback={null}>
          <FunnelBeacon />
        </Suspense>
        <PopupHost />
        <CompareTray />
        <SpinHost />
        <ActivityTracker />
        <RevealOnScroll />
        <AmbientLight />
        <PwaRegister enabled={process.env.NODE_ENV === 'production'} />
      </body>
    </html>
  );
}
