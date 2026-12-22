import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { panelAccess } from '@gk/auth/roles';
import { Card } from '@gk/ui';
import { StaffForm } from '@/app/login/login-form';
import { t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';

export const metadata: Metadata = { title: t.auth.staffTitle, robots: { index: false } };

/** Password sign-in for staff, kept off the shopper login page (linked from the footer). */
export default async function StaffLoginPage({ searchParams }: PageProps<'/staff/login'>) {
  const { next } = await searchParams;
  const user = await currentUser();
  const access = user ? panelAccess(user) : null;
  const panel = access?.admin
    ? '/admin'
    : access?.store
      ? '/store'
      : access?.agent
        ? '/agent'
        : access?.partner
          ? '/partner'
          : null;
  const asked =
    typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : null;
  // Signed-in staff go straight on; a signed-in shopper can still sign in here as staff.
  if (panel) redirect((asked ?? panel) as never);
  const target = asked ?? '/admin';
  return (
    <Card className="mx-auto max-w-md space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold">{t.auth.staffTitle}</h1>
        <p className="text-sm text-ink-500">{t.auth.staffIntro}</p>
      </div>
      <StaffForm next={target} t={t.auth} />
      <p className="border-t border-ink-100 pt-4 text-center text-sm">
        <Link href="/login" className="font-semibold text-brand-700 hover:underline">
          {t.auth.customerLoginLink}
        </Link>
      </p>
    </Card>
  );
}
