'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { logoutAction } from '@/app/actions/auth';
import { categoryLook } from '@/lib/category-look';
import { format, t } from '@/lib/i18n';
import type { MenuCategory } from '@/server/categories';
import type { Brand } from '@/server/brand';
import { BrandMark } from '../panel/brand-mark';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  MenuIcon,
  SchoolIcon,
  StoreIcon,
  UserIcon,
} from '../icons';

const noop = () => () => {};
const useMounted = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

/** Lets the phone tab bar open this menu. */
export const MENU_OPEN_EVENT = 'gk:menu-open';

export type MenuLink = { href: string; label: string };

/**
 * Phones and tablets: a menu button that slides in a full-screen menu with every category,
 * schools and the account links. Portalled to <body> so the blurred header does not clip it.
 */
export function MobileMenu({
  categories,
  account,
  staff,
  signedIn,
  brand,
}: {
  categories: MenuCategory[];
  account: MenuLink[];
  staff: MenuLink[];
  signedIn: boolean;
  brand: Brand;
}) {
  const [open, setOpen] = useState(false);
  const mounted = useMounted();
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  // Close after navigating (render-time update instead of an effect).
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(MENU_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(MENU_OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const row =
    'flex items-center gap-3 rounded-2xl px-3 py-3 text-[0.95rem] font-semibold text-ink-900 transition-colors hover:bg-brand-50 active:bg-brand-50';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="site-menu"
        className="grid size-10 shrink-0 place-items-center rounded-xl text-ink-900 transition-colors hover:bg-ink-100 lg:hidden"
        data-testid="menu-button"
      >
        <MenuIcon className="size-6" />
        <span className="sr-only">{t.nav.menu}</span>
      </button>
      {mounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-[60] overflow-hidden transition-[visibility] lg:hidden ${open ? 'visible' : 'invisible delay-300'}`}
            aria-hidden={!open}
          >
            <button
              type="button"
              tabIndex={-1}
              aria-label={t.panel.closeMenu}
              onClick={() => setOpen(false)}
              className={`absolute inset-0 bg-ink-900/45 transition-opacity duration-300 ease-out ${open ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
              id="site-menu"
              role="dialog"
              aria-modal="true"
              aria-label={t.nav.menu}
              className={`absolute inset-y-0 left-0 flex w-3/4 max-w-sm flex-col bg-canvas shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform motion-reduce:transition-none ${
                open ? 'translate-x-0' : '-translate-x-full'
              }`}
              data-testid="site-menu"
            >
              <div className="flex items-center justify-between border-b border-ink-300/60 bg-white px-4 py-3">
                <Link href="/" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
                  <BrandMark logoUrl={brand.logoUrl} />
                  <span
                    className={`font-display text-lg font-extrabold tracking-tight ${
                      brand.showName ? '' : 'sr-only'
                    }`}
                  >
                    {brand.name}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="grid size-10 place-items-center rounded-xl text-ink-700 hover:bg-ink-100"
                  aria-label={t.nav.closeMenu}
                >
                  <CloseIcon className="size-6" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain px-3 pt-4 pb-10">
                <p className="px-3 pb-2 text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
                  {t.nav.categories}
                </p>
                <ul className="space-y-1">
                  {categories.map((c) => {
                    const look = categoryLook(c.slug);
                    const tile = (
                      <span
                        aria-hidden="true"
                        className={`grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-xl ${look.tint}`}
                      >
                        {look.emoji}
                      </span>
                    );
                    return (
                      <li key={c.slug}>
                        {c.children.length === 0 ? (
                          <Link href={`/c/${c.slug}` as Route} className={row}>
                            {tile}
                            <span className="flex-1">{c.name}</span>
                            <ChevronRightIcon className="size-5 text-ink-500" />
                          </Link>
                        ) : (
                          <details className="group">
                            <summary
                              className={`${row} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                            >
                              {tile}
                              <span className="flex-1">{c.name}</span>
                              <ChevronDownIcon className="size-5 text-ink-500 transition-transform group-open:rotate-180" />
                            </summary>
                            <ul className="mt-1 mb-2 ml-[4.25rem] space-y-0.5 border-l-2 border-brand-100 pl-3">
                              <li>
                                <Link
                                  href={`/c/${c.slug}` as Route}
                                  className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                                >
                                  {format(t.nav.viewAll, { name: c.name })}
                                </Link>
                              </li>
                              {c.children.map((x) => (
                                <li key={x.slug}>
                                  <Link
                                    href={`/c/${x.slug}` as Route}
                                    className="block rounded-xl px-3 py-2.5 text-sm text-ink-700 hover:bg-brand-50"
                                  >
                                    {x.name}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <Link
                  href="/schools"
                  className="mt-4 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-accent-500 to-accent-700 px-4 py-4 font-semibold text-white shadow-lift"
                >
                  <SchoolIcon className="size-6" />
                  <span className="flex-1">{t.nav.schoolKits}</span>
                  <ChevronRightIcon className="size-5" />
                </Link>
                <Link
                  href="/booklists"
                  className="mt-2 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-brand-500 to-brand-700 px-4 py-4 font-semibold text-white shadow-lift"
                >
                  <SchoolIcon className="size-6" />
                  <span className="flex-1">{t.growth.booklists.shopTitle}</span>
                  <ChevronRightIcon className="size-5" />
                </Link>
                <Link
                  href="/stores"
                  className="mt-2 flex items-center gap-3 rounded-2xl border border-ink-300 bg-white px-4 py-4 font-semibold text-ink-900"
                >
                  <StoreIcon className="size-6 text-brand-600" />
                  <span className="flex-1">{t.stores.title}</span>
                  <ChevronRightIcon className="size-5" />
                </Link>

                <p className="mt-6 px-3 pb-2 text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
                  {t.nav.yourAccount}
                </p>
                <ul className="overflow-hidden rounded-2xl border border-ink-300/60 bg-white">
                  {account.map((l) => (
                    <li key={l.href} className="border-b border-ink-100 last:border-0">
                      <Link
                        href={l.href as Route}
                        className="flex items-center justify-between px-4 py-3.5 text-sm font-medium hover:bg-brand-50"
                      >
                        {l.label}
                        <ChevronRightIcon className="size-4 text-ink-500" />
                      </Link>
                    </li>
                  ))}
                  {signedIn ? (
                    <li>
                      <form action={logoutAction}>
                        <button
                          type="submit"
                          className="w-full px-4 py-3.5 text-left text-sm font-medium text-danger hover:bg-red-50"
                        >
                          {t.nav.logout}
                        </button>
                      </form>
                    </li>
                  ) : (
                    <li>
                      <Link
                        href="/login"
                        className="flex items-center gap-2 px-4 py-3.5 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                      >
                        <UserIcon className="size-4" />
                        {t.nav.login}
                      </Link>
                    </li>
                  )}
                </ul>

                {staff.length > 0 && (
                  <>
                    <p className="mt-6 px-3 pb-2 text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
                      {t.nav.staff}
                    </p>
                    <ul className="grid grid-cols-2 gap-2">
                      {staff.map((l) => (
                        <li key={l.href}>
                          <Link
                            href={l.href as Route}
                            className="flex h-12 items-center justify-center rounded-2xl bg-ink-900 px-3 text-sm font-semibold text-white hover:bg-ink-700"
                          >
                            {l.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
