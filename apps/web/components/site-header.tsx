import Link from 'next/link';
import { panelAccess } from '@gk/auth/roles';
import { currentUser } from '@/server/auth';
import { t } from '@/lib/i18n';
import { logoutAction } from '@/app/actions/auth';
import { cartCount, cartQuantities } from '@gk/core';
import { HeaderHeight } from '@/components/header-height';
import { CartQuantitiesSeed } from '@/components/cart/cart-quantities';
import { cartOwner } from '@/server/cart';
import { menuCategories } from '@/server/categories';
import { db } from '@/server/db';
import { CartDrawer } from './cart/cart-drawer';
import { SchoolIcon, SearchIcon, UserIcon } from './icons';
import { LocationChip } from './location-chip';
import { CategoryBar } from './nav/category-bar';
import { MobileMenu, type MenuLink } from './nav/mobile-menu';

const navBase =
  'h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-700 transition-colors hover:bg-brand-50 hover:text-brand-700';
const navLink = `inline-flex ${navBase}`;
/** Only on wide screens; below lg these links live in the slide-in menu. */
const wideLink = `hidden lg:inline-flex ${navBase}`;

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
  const [count, quantities, categories] = await Promise.all([
    owner ? cartCount(db(), owner) : Promise.resolve(0),
    owner ? cartQuantities(db(), owner) : Promise.resolve({}),
    menuCategories(),
  ]);
  const staff: MenuLink[] = [
    ...(access.admin ? [{ href: '/admin', label: t.nav.admin }] : []),
    ...(access.store ? [{ href: '/store', label: t.nav.store }] : []),
    ...(access.agent ? [{ href: '/agent', label: t.nav.agent }] : []),
  ];
  const account: MenuLink[] = user
    ? [
        { href: '/account/orders', label: t.nav.orders },
        { href: '/account', label: t.nav.account },
      ]
    : [];
  return (
    <header className="sticky top-0 z-40 border-b border-ink-300/60 bg-white/85 backdrop-blur-md supports-[backdrop-filter]:bg-white/75">
      <HeaderHeight />
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2.5 sm:gap-x-3 sm:px-4">
        <MobileMenu
          categories={categories}
          account={account}
          staff={staff}
          signedIn={Boolean(user)}
        />
        <Link href="/" className="flex items-center gap-2.5 rounded-xl pr-1">
          <BrandMark />
          <span className="font-display text-base font-extrabold tracking-tight text-ink-900 sm:text-lg">
            {t.app.name}
          </span>
        </Link>
        <div className="order-4 w-full md:order-none md:w-auto">
          <LocationChip />
        </div>
        <form
          action="/search"
          method="get"
          role="search"
          className="order-3 w-full md:order-none md:w-auto md:flex-1"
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
              className="h-11 w-full rounded-full border border-ink-300 bg-ink-100/60 pr-24 pl-10 text-sm transition-colors placeholder:text-ink-500 hover:border-ink-500/50 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100 focus:outline-none"
            />
            <button
              type="submit"
              className="absolute top-1 right-1 h-9 rounded-full bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
            >
              {t.catalog.search}
            </button>
          </div>
        </form>
        <nav aria-label="Main" className="ml-auto flex items-center justify-end gap-1">
          <Link href="/schools" className={wideLink}>
            <SchoolIcon className="size-4" />
            {t.catalog.schools}
          </Link>
          {staff.map((l) => (
            <Link key={l.href} href={l.href as '/admin'} className={wideLink}>
              {l.label}
            </Link>
          ))}
          {user ? (
            <>
              <Link href="/account/orders" className={wideLink}>
                {t.nav.orders}
              </Link>
              <Link href="/account" className={navLink}>
                <UserIcon className="size-5 lg:size-4" />
                <span className="sr-only lg:not-sr-only">{t.nav.account}</span>
              </Link>
              <form action={logoutAction} className="hidden lg:block">
                <button type="submit" className={navLink}>
                  {t.nav.logout}
                </button>
              </form>
            </>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink-300 bg-white px-3 text-sm font-semibold text-ink-900 transition-colors hover:border-brand-500 hover:text-brand-700"
            >
              <UserIcon className="size-4" />
              <span className="sr-only sm:not-sr-only">{t.nav.login}</span>
            </Link>
          )}
          <CartDrawer initialCount={count} />
          <CartQuantitiesSeed quantities={quantities} />
        </nav>
      </div>
      <CategoryBar categories={categories} />
    </header>
  );
}
