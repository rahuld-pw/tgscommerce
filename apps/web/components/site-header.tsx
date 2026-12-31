import Link from 'next/link';
import { panelAccess } from '@gk/auth/roles';
import { currentUser } from '@/server/auth';
import { t } from '@/lib/i18n';
import { logoutAction } from '@/app/actions/auth';
import { cartCount, cartQuantities } from '@gk/core';
import { CartQuantitiesSeed } from '@/components/cart/cart-quantities';
import { cartOwner } from '@/server/cart';
import { menuCategories } from '@/server/categories';
import { db } from '@/server/db';
import { CartDrawer } from './cart/cart-drawer';
import { SchoolIcon, StoreIcon, UserIcon } from './icons';
import { SearchBox } from './nav/search-box';
import { LocationChip } from './location-chip';
import { CategoryBar } from './nav/category-bar';
import { MobileMenu, type MenuLink } from './nav/mobile-menu';
import { BottomNav } from './nav/bottom-nav';
import { BrandMark } from './panel/brand-mark';
import { siteBrand } from '@/server/brand';

const navBase =
  'h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-700 transition-colors hover:bg-brand-50 hover:text-brand-700';
const navLink = `inline-flex ${navBase}`;
/** Only on wide screens; below lg these links live in the slide-in menu. */
const wideLink = `hidden lg:inline-flex ${navBase}`;

export async function SiteHeader() {
  const user = await currentUser();
  const brand = await siteBrand();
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
    ...(access.partner && !access.admin ? [{ href: '/partner', label: t.growth.nav.partner }] : []),
  ];
  const account: MenuLink[] = user
    ? [
        { href: '/account/orders', label: t.nav.orders },
        { href: '/account/rewards', label: t.growth.rewards.title },
        { href: '/account', label: t.nav.account },
      ]
    : [];
  return (
    <header
      data-site-header
      className="gk-glass sticky top-0 z-40 border-b border-white/60 shadow-[0_1px_0_rgb(28_25_23/0.06),0_8px_24px_-16px_rgb(28_25_23/0.25)]"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2.5 sm:gap-x-3 sm:px-4">
        <MobileMenu
          categories={categories}
          account={account}
          staff={staff}
          signedIn={Boolean(user)}
          brand={brand}
        />
        <Link href="/" className="flex items-center gap-2.5 rounded-xl pr-1">
          <BrandMark logoUrl={brand.logoUrl} />
          <span
            className={`font-display text-base font-extrabold tracking-tight text-ink-900 sm:text-lg ${
              brand.showName ? '' : 'sr-only'
            }`}
          >
            {brand.name}
          </span>
        </Link>
        <div className="order-4 w-full md:order-none md:w-auto">
          <LocationChip />
        </div>
        <div className="order-3 w-full md:order-none md:w-auto md:flex-1">
          <SearchBox />
        </div>
        <nav aria-label="Main" className="ml-auto flex items-center justify-end gap-1">
          <Link href="/schools" className={wideLink}>
            <SchoolIcon className="size-4" />
            {t.catalog.schools}
          </Link>
          <Link href="/stores" className={wideLink}>
            <StoreIcon className="size-4" />
            {t.stores.nav}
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

/** The phone tab bar, rendered outside the sticky header (its backdrop blur would trap `fixed`). */
export async function ShopTabs() {
  const user = await currentUser();
  return <BottomNav signedIn={Boolean(user)} />;
}
