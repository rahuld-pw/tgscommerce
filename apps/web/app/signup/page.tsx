import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { listSchools } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';
import { db } from '@/server/db';
import { SignupForm } from './signup-form';

export const metadata: Metadata = { title: t.auth.signupTitle, robots: { index: false } };

export default async function SignupPage({ searchParams }: PageProps<'/signup'>) {
  const { next } = await searchParams;
  const target =
    typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/account';
  if (await currentUser()) redirect(target as never);
  const schools = await listSchools(db());
  return (
    <SignupForm
      next={target}
      t={t.auth}
      legal={{ terms: t.legal.footer.terms, privacy: t.legal.footer.privacy }}
      schools={schools.map((s) => ({ value: s.id, label: `${s.name} · ${s.city}` }))}
      grades={Array.from({ length: 15 }, (_, i) => i - 2).map((g) => ({
        value: String(g),
        label: gradeLabel(g),
      }))}
    />
  );
}
