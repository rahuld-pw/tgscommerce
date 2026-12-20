import Link from 'next/link';
import { format, t } from '@/lib/i18n';
import { legalDetails } from '@/server/legal';
import { BrandMark } from './site-header';

const link = 'text-sm text-white/70 transition-colors hover:text-white';

export function SiteFooter() {
  const d = legalDetails();
  return (
    <footer className="mt-16 bg-accent-900 text-white" data-site-footer>
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="font-display text-lg font-extrabold">{t.app.name}</span>
          </div>
          <p className="max-w-xs text-sm text-white/70">{t.footer.blurb}</p>
        </div>
        <nav aria-label={t.footer.shop} className="space-y-3">
          <h2 className="text-xs font-bold tracking-widest text-brand-300 uppercase">
            {t.footer.shop}
          </h2>
          <ul className="space-y-2">
            <li>
              <Link href="/schools" className={link}>
                {t.catalog.schools}
              </Link>
            </li>
            <li>
              <Link href="/search?type=kit" className={link}>
                {t.footer.kits}
              </Link>
            </li>
            <li>
              <Link href="/search" className={link}>
                {t.footer.allProducts}
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-label={t.footer.help} className="space-y-3">
          <h2 className="text-xs font-bold tracking-widest text-brand-300 uppercase">
            {t.footer.help}
          </h2>
          <ul className="space-y-2">
            <li>
              <Link href="/account/orders" className={link}>
                {t.nav.orders}
              </Link>
            </li>
            <li>
              <Link href="/account" className={link}>
                {t.nav.account}
              </Link>
            </li>
            <li className="text-sm text-white/70">
              {format(t.legal.footer.contact, { email: d.email })}
            </li>
          </ul>
        </nav>
        <nav aria-label={t.legal.footer.privacy} className="space-y-3">
          <h2 className="text-xs font-bold tracking-widest text-brand-300 uppercase">
            {t.footer.legal}
          </h2>
          <ul className="space-y-2">
            <li>
              <Link href="/privacy" className={link}>
                {t.legal.footer.privacy}
              </Link>
            </li>
            <li>
              <Link href="/terms" className={link}>
                {t.legal.footer.terms}
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-white/60">
          {format(t.legal.footer.entity, { year: new Date().getFullYear(), entity: d.entity })}
        </p>
      </div>
    </footer>
  );
}
