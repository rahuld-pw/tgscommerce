import type { Metadata, Viewport } from 'next';
import { Noto_Sans, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { PwaRegister } from '@/components/pwa/pwa-register';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { PopupHost } from '@/components/marketing/popup-host';
import { t } from '@/lib/i18n';
import { siteBrand } from '@/server/brand';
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

/** Page titles use the shop name set at Admin → Site content (D-122). */
export async function generateMetadata(): Promise<Metadata> {
  const { name } = await siteBrand();
  return {
    title: { default: name, template: `%s · ${name}` },
    description: t.app.tagline,
    applicationName: name,
    appleWebApp: { capable: true, title: t.pwa.shortName, statusBarStyle: 'default' },
    icons: { apple: '/icons/apple-touch-icon.png' },
    formatDetection: { telephone: false },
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
        <PopupHost />
        <PwaRegister enabled={process.env.NODE_ENV === 'production'} />
      </body>
    </html>
  );
}
