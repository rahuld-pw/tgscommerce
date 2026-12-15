import Link from 'next/link';
import { panelAccess } from '@gk/auth/roles';
import { currentUser } from '@/server/auth';
import { t } from '@/lib/i18n';
import { logoutAction } from '@/app/actions/auth';
import { LocationChip } from './location-chip';

export async function SiteHeader() {
  const user = await currentUser();
  const access = panelAccess(user);
  return (
    <header className="border-b border-ink-300 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <Link href="/" className="text-lg font-bold text-brand-700">
          {t.app.name}
        </Link>
        <LocationChip />
        <form
          action="/search"
          method="get"
          role="search"
          className="order-last flex w-full gap-2 md:order-none md:w-auto md:flex-1"
        >
          <label htmlFor="site-search" className="sr-only">
            {t.catalog.search}
          </label>
          <input
            id="site-search"
            name="q"
            type="search"
            placeholder={t.catalog.searchPlaceholder}
            className="h-9 w-full rounded-md border border-ink-300 px-3 text-sm"
          />
          <button
            type="submit"
            className="rounded-md bg-brand-600 px-3 text-sm font-medium text-white"
          >
            {t.catalog.search}
          </button>
        </form>
        <nav aria-label="Main" className="ml-auto flex items-center gap-3 text-sm">
          <Link href="/schools" className="hover:underline">
            {t.catalog.schools}
          </Link>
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
