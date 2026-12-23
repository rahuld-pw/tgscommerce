import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentUser } from '@/server/auth';
import { customerLogin } from '@/server/services';
import { t } from '@/lib/i18n';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Log in', robots: { index: false } };

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { next } = await searchParams;
  const target =
    typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/account';
  if (await currentUser()) redirect(target as never);
  return <LoginForm next={target} t={t.auth} methods={await customerLogin()} />;
}
