import Link from 'next/link';
import { panelAccess } from '@gk/auth/roles';
import { currentUser } from '@/server/auth';
import { t } from '@/lib/i18n';
import { logoutAction } from '@/app/actions/auth';

export async function SiteHeader() {
  const user = await currentUser();
  const access = panelAccess(user);
  return (
    <header className="border-b border-ink-300 bg-white">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="text-lg font-bold text-brand-700">
          {t.app.name}
        </Link>
        <nav aria-label="Main" className="ml-auto flex items-center gap-3 text-sm">
          {access.admin && (
            <Link href="/admin" className="hover:underline">
              {t.nav.admin}
            </Link>
          )}
          {access.store && (
            <Link href="/store" className="hover:underline">
              {t.nav.store}
            </Link>
          )}
          {access.agent && (
            <Link href="/agent" className="hover:underline">
              {t.nav.agent}
            </Link>
          )}
          {user ? (
            <>
              <Link href="/account" className="hover:underline">
                {t.nav.account}
              </Link>
              <form action={logoutAction}>
                <button type="submit" className="text-ink-700 hover:underline">
                  {t.nav.logout}
                </button>
              </form>
            </>
          ) : (
            <Link href="/login" className="font-medium text-brand-700 hover:underline">
              {t.nav.login}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
