import Link from 'next/link';
import { format, t } from '@/lib/i18n';
import { legalDetails } from '@/server/legal';

export function SiteFooter() {
  const d = legalDetails();
  return (
    <footer className="mt-12 border-t border-ink-300 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-ink-700">
        <p>{format(t.legal.footer.entity, { year: new Date().getFullYear(), entity: d.entity })}</p>
        <nav aria-label={t.legal.footer.privacy} className="flex flex-wrap gap-4">
          <Link href="/privacy" className="hover:underline">
            {t.legal.footer.privacy}
          </Link>
          <Link href="/terms" className="hover:underline">
            {t.legal.footer.terms}
          </Link>
          <span>{format(t.legal.footer.contact, { email: d.email })}</span>
        </nav>
      </div>
    </footer>
  );
}
