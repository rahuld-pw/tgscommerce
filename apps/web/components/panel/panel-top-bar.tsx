'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { logoutAction } from '@/app/actions/auth';
import { t } from '@/lib/i18n';
import { ArrowRightIcon, MenuIcon, SearchIcon } from '../icons';
import { PANEL_MENU_EVENT, activeHref, type PanelGroup } from './panel-nav';

/** "Asha Rao" → "AR"; an e-mail or phone gives its first two letters or digits. */
function initials(name: string): string {
  const words = name.split(/[\s@.]+/).filter(Boolean);
  if (words.length >= 2 && !name.includes('@'))
    return (words[0]![0]! + words[1]![0]!).toUpperCase();
  return (
    name
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 2)
      .toUpperCase() || '•'
  );
}

/**
 * The bar above every panel page: menu button (phones), breadcrumb with the page name, an
 * optional search, switches to the other panels the user may open, the shop and log out.
 */
export function PanelTopBar({
  title,
  groups,
  search,
  switcher,
  shopName,
  userName,
}: {
  title: string;
  groups: PanelGroup[];
  search?: { action: string; placeholder: string };
  switcher: { href: string; label: string }[];
  shopName: string;
  userName: string;
}) {
  const pathname = usePathname();
  const links = groups.flatMap((g) => g.links);
  const active = activeHref(
    pathname,
    links.map((l) => l.href),
  );
  const current = links.find((l) => l.href === active);
  const section = groups.find((g) => g.links.some((l) => l.href === active))?.label;
  const here = switcher.find((s) => pathname === s.href || pathname.startsWith(`${s.href}/`));

  return (
    <header
      className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ink-300/60 bg-white/85 px-3 backdrop-blur-md sm:px-6 lg:px-8"
      data-panel-top-bar
    >
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(PANEL_MENU_EVENT))}
        className="grid size-10 shrink-0 place-items-center rounded-xl text-ink-700 hover:bg-ink-100 lg:hidden"
      >
        <MenuIcon className="size-5" />
        <span className="sr-only">{t.panel.menu}</span>
      </button>
      <div className="min-w-0 flex-1 lg:flex-none">
        <p className="truncate text-[0.7rem] font-bold tracking-[0.12em] text-ink-500 uppercase">
          {title}
          {section ? ` · ${section}` : ''}
        </p>
        <p className="truncate font-display text-base leading-tight font-extrabold text-ink-900">
          {current?.label ?? title}
        </p>
      </div>

      {search && (
        <form
          action={search.action}
          method="get"
          role="search"
          className="mx-auto hidden w-full max-w-md min-w-0 md:block"
        >
          <label className="relative block">
            <span className="sr-only">{search.placeholder}</span>
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-500" />
            <input
              name="q"
              type="search"
              placeholder={search.placeholder}
              className="h-10 w-full rounded-full border border-ink-300/80 bg-ink-100/60 pr-4 pl-10 text-sm placeholder:text-ink-500 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100 focus:outline-none"
            />
          </label>
        </form>
      )}

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        {switcher.length > 0 && (
          <nav
            aria-label={t.panel.switchPanel}
            className="hidden items-center rounded-full bg-ink-100 p-1 xl:flex"
          >
            {switcher.map((s) => (
              <Link
                key={s.href}
                href={s.href as Route}
                aria-current={here?.href === s.href ? 'page' : undefined}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  here?.href === s.href
                    ? 'bg-white text-ink-900 shadow-sm'
                    : 'text-ink-500 hover:text-ink-900'
                }`}
              >
                {s.label}
              </Link>
            ))}
          </nav>
        )}
        <Link
          href="/"
          className="hidden items-center gap-1.5 rounded-full border border-ink-300/80 px-3 py-1.5 text-xs font-semibold text-ink-700 transition-colors hover:border-brand-500 hover:text-brand-700 whitespace-nowrap sm:inline-flex"
        >
          <span className="max-w-40 truncate">{t.panel.viewShop.replace('{shop}', shopName)}</span>
          <ArrowRightIcon className="size-3.5" />
        </Link>
        <span
          className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-accent-600 text-xs font-bold text-white"
          title={userName}
          aria-hidden
        >
          {initials(userName)}
        </span>
        <form action={logoutAction}>
          <button
            type="submit"
            className="rounded-full px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900"
          >
            {t.nav.logout}
          </button>
        </form>
      </div>
    </header>
  );
}
