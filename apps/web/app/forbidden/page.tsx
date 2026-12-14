import Link from 'next/link';
import { t } from '@/lib/i18n';

export default function ForbiddenPage() {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">403</h1>
      <p>{t.auth.forbidden}</p>
      <Link href="/" className="text-brand-700 underline">
        {t.nav.home}
      </Link>
    </div>
  );
}
