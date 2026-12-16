import Link from 'next/link';
import { panelAccess } from '@gk/auth/roles';
import { currentUser } from '@/server/auth';
import { t } from '@/lib/i18n';
import { logoutAction } from '@/app/actions/auth';
import { cartCount } from '@gk/core';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';
import { CartIcon, SchoolIcon, SearchIcon, UserIcon } from './icons';
import { LocationChip } from './location-chip';

const navLink =
  'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-700 transition-colors hover:bg-brand-50 hover:text-brand-700';

export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-400 via-brand-500 to-brand-700 font-display text-lg font-extrabold text-white shadow-sm ${className}`}
    >
      G
    </span>
  );
}

export async function SiteHeader() {
  const user = await currentUser();
  const access = panelAccess(user);
  const owner = await cartOwner();
  const count = owner ? await cartCount(db(), owner) : 0;
  return (
    <header className="sticky top-0 z-40 border-b border-ink-300/60 bg-white/85 backdrop-blur-md supports-[backdrop-filter]:bg-white/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
        <Link href="/" className="flex items-center gap-2.5 rounded-xl pr-2">
          <BrandMark />
          <span className="font-display text-base font-extrabold tracking-tight text-ink-900 sm:text-lg">
            {t.app.name}
          </span>
        </Link>
        <div className="order-2 md:order-none">
          <LocationChip />
        </div>
        <form
          action="/search"
          method="get"
          role="search"
          className="order-last w-full md:order-none md:w-auto md:flex-1"
        >
          <label htmlFor="site-search" className="sr-only">
            {t.catalog.search}
          </label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-500" />
            <input
              id="site-search"
              name="q"
              type="search"
              placeholder={t.catalog.searchPlaceholder}
              className="h-10 w-full rounded-full border border-ink-300 bg-ink-100/60 pr-24 pl-10 text-sm transition-colors placeholder:text-ink-500 hover:border-ink-500/50 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100 focus:outline-none"
            />
            <button
              type="submit"
              className="absolute top-1 right-1 h-8 rounded-full bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
            >
              {t.catalog.search}
            </button>
          </div>
        </form>
        <nav
          aria-label="Main"
          className="order-1 ml-auto flex flex-wrap items-center justify-end gap-1 md:order-none"
        >
          <Link href="/schools" className={navLink}>
            <SchoolIcon className="size-4" />
            <span className="sr-only sm:not-sr-only">{t.catalog.schools}</span>
          </Link>
          {access.admin && (
            <Link href="/admin" className={navLink}>
              {t.nav.admin}
            </Link>
          )}
          {access.store && (
            <Link href="/store" className={navLink}>
              {t.nav.store}
            </Link>
          )}
          {access.agent && (
            <Link href="/agent" className={navLink}>
              {t.nav.agent}
            </Link>
          )}
          {user ? (
            <>
              <Link href="/account/orders" className={`${navLink} hidden sm:inline-flex`}>
                {t.nav.orders}
              </Link>
              <Link href="/account" className={navLink}>
                <UserIcon className="size-4" />
                <span className="sr-only sm:not-sr-only">{t.nav.account}</span>
              </Link>
              <form action={logoutAction}>
                <button type="submit" className={navLink}>
                  {t.nav.logout}
                </button>
              </form>
            </>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink-300 bg-white px-3.5 text-sm font-semibold text-ink-900 transition-colors hover:border-brand-500 hover:text-brand-700"
            >
              <UserIcon className="size-4" />
              <span className="sr-only sm:not-sr-only">{t.nav.login}</span>
            </Link>
          )}
          <Link
            href="/cart"
            className="relative inline-flex h-9 items-center gap-1.5 rounded-full bg-ink-900 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
            data-testid="cart-link"
          >
            <CartIcon className="size-4" />
            <span className="sr-only sm:not-sr-only">{t.nav.cart}</span>
            {count > 0 && (
              <span
                className="ml-0.5 grid min-w-5 place-items-center rounded-full bg-brand-400 px-1 text-xs font-bold text-ink-900"
                data-testid="cart-count"
              >
                {count}
              </span>
            )}
          </Link>
        </nav>
      </div>
    </header>
  );
}
