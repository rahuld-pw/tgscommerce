import Link from 'next/link';
import type { Route } from 'next';
import { unstable_rethrow } from 'next/navigation';
import type { SiteContent } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { legalDetails, siteContent } from '@/server/legal';
import { siteBrand } from '@/server/brand';
import { BrandMark } from './panel/brand-mark';

const link = 'text-sm text-white/70 transition-colors hover:text-white';
const heading = 'text-xs font-bold tracking-widest text-brand-300 uppercase';

/** Footer text, contact and policy links come from /admin/content (D-113). */
export async function SiteFooter() {
  const brand = await siteBrand();
  let content: SiteContent | null = null;
  let d: Awaited<ReturnType<typeof legalDetails>> | null = null;
  try {
    [content, d] = await Promise.all([siteContent(), legalDetails()]);
  } catch (err) {
    // The footer must never take a page down; it falls back to the built-in text.
    unstable_rethrow(err);
  }
  const c = content?.contact;
  const telHref = (n: string) => `tel:${n.replace(/[^\d+]/g, '')}`;
  const waHref = (n: string) =>
    `https://wa.me/${n.replace(/\D/g, '').replace(/^(?=\d{10}$)/, '91')}`;
  const extraPolicies = (['shipping', 'returns'] as const).filter((k) => content?.policies[k].body);

  return (
    <footer className="mt-16 bg-accent-900 text-white" data-site-footer>
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            {brand.logoUrl ? (
              <span className="rounded-xl bg-white p-1.5">
                <BrandMark logoUrl={brand.logoUrl} />
              </span>
            ) : (
              <BrandMark />
            )}
            <span
              className={`font-display text-lg font-extrabold ${brand.showName ? '' : 'sr-only'}`}
            >
              {brand.name}
            </span>
          </div>
          <p className="max-w-xs text-sm whitespace-pre-line text-white/70">
            {content?.footerBlurb || t.footer.blurb}
          </p>
          {(c?.address || c?.hours) && (
            <address className="space-y-1 text-sm text-white/60 not-italic">
              {c.address && <p className="whitespace-pre-line">{c.address}</p>}
              {c.hours && <p>{c.hours}</p>}
            </address>
          )}
        </div>
        <nav aria-label={t.footer.shop} className="space-y-3">
          <h2 className={heading}>{t.footer.shop}</h2>
          <ul className="space-y-2">
            <li>
              <Link href="/schools" className={link}>
                {t.catalog.schools}
              </Link>
            </li>
            <li>
              <Link href="/stores" className={link}>
                {t.stores.nav}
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
          <h2 className={heading}>{t.footer.help}</h2>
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
            <li>
              <Link href="/signup" className={link}>
                {t.content.footerLinks.signup}
              </Link>
            </li>
            {d && (
              <li>
                {d.email === t.legal.missing ? (
                  <span className="text-sm text-white/70">
                    {format(t.legal.footer.contact, { email: d.email })}
                  </span>
                ) : (
                  <a href={`mailto:${d.email}`} className={link}>
                    {format(t.content.footerLinks.email, { email: d.email })}
                  </a>
                )}
              </li>
            )}
            {c?.phone && (
              <li>
                <a href={telHref(c.phone)} className={link}>
                  {format(t.content.footerLinks.phone, { phone: c.phone })}
                </a>
              </li>
            )}
            {c?.whatsapp && (
              <li>
                <a href={waHref(c.whatsapp)} className={link} rel="noopener" target="_blank">
                  {format(t.content.footerLinks.whatsapp, { phone: c.whatsapp })}
                </a>
              </li>
            )}
          </ul>
        </nav>
        <nav aria-label={t.footer.legal} className="space-y-3">
          <h2 className={heading}>{t.footer.legal}</h2>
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
            {extraPolicies.map((k) => (
              <li key={k}>
                <Link href={`/policies/${k}` as Route} className={link}>
                  {t.content.policyTitles[k]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 text-xs text-white/60">
          <p>
            {format(t.legal.footer.entity, {
              year: new Date().getFullYear(),
              entity: d?.entity ?? t.legal.missing,
            })}
            {content?.business.gstin &&
              ` · ${format(t.content.footerLinks.gstin, { gstin: content.business.gstin })}`}
          </p>
          <Link
            href="/staff/login"
            className="text-white/50 transition-colors hover:text-white"
            data-testid="staff-login-link"
          >
            {t.content.footerLinks.staffLogin}
          </Link>
        </div>
      </div>
    </footer>
  );
}
