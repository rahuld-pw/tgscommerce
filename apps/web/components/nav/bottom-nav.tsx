'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import type { ComponentType, SVGProps } from 'react';
import { t } from '@/lib/i18n';
import { CART_OPEN_EVENT, useCartCount } from '../cart/cart-drawer';
import { BookIcon, CartIcon, GridIcon, HomeIcon, UserIcon } from '../icons';
import { MENU_OPEN_EVENT } from './mobile-menu';

/** Pages where a tab bar would get in the way: staff panels, checkout and sign-in. */
const HIDDEN = /^\/(admin|store|agent|partner|staff|checkout|login|signup|auth)(\/|$)/;

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * Phones only: an app-style tab bar fixed to the bottom of the shop. Categories opens the
 * full-screen menu and Cart the slide-in cart; without JavaScript both are plain links.
 */
export function BottomNav({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  const count = useCartCount();
  if (HIDDEN.test(pathname)) return null;

  const item = (active: boolean) =>
    `relative flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-semibold transition-colors ${
      active ? 'text-brand-700' : 'text-ink-500 hover:text-ink-900'
    }`;
  const dot = (active: boolean) =>
    `grid h-7 w-12 place-items-center rounded-full transition-colors ${active ? 'bg-brand-100' : ''}`;
  const tab = (href: Route, label: string, I: Icon, active: boolean, onOpen?: string) => (
    <Link
      key={label}
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={
        onOpen
          ? (e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              window.dispatchEvent(new Event(onOpen));
            }
          : undefined
      }
      className={item(active)}
      data-cart-target={onOpen === CART_OPEN_EVENT ? '' : undefined}
    >
      <span className={dot(active)}>
        <I className="size-5" />
      </span>
      {label}
      {onOpen === CART_OPEN_EVENT && count > 0 && (
        <span
          className="absolute top-1 left-1/2 ml-2 grid min-w-4.5 place-items-center rounded-full bg-brand-600 px-1 text-[10px] leading-4.5 font-bold text-white ring-2 ring-white"
          data-testid="bottom-cart-count"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );

  return (
    <>
      {/* Room at the end of the page so the bar never covers the footer. */}
      <div aria-hidden className="h-16 md:hidden" />
      <nav
        aria-label={t.nav.tabs}
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-ink-300/60 bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_-12px_rgba(28,25,23,0.25)] backdrop-blur-md md:hidden"
        data-testid="bottom-nav"
      >
        {tab('/', t.nav.home, HomeIcon, pathname === '/')}
        {tab(
          '/search' as Route,
          t.nav.tabCategories,
          GridIcon,
          pathname.startsWith('/c/'),
          MENU_OPEN_EVENT,
        )}
        {tab('/booklists', t.growth.nav.booklists, BookIcon, pathname.startsWith('/booklists'))}
        {tab('/cart', t.nav.cart, CartIcon, pathname === '/cart', CART_OPEN_EVENT)}
        {tab(
          (signedIn ? '/account' : '/login') as Route,
          signedIn ? t.nav.account : t.nav.login,
          UserIcon,
          pathname.startsWith('/account'),
        )}
      </nav>
    </>
  );
}
