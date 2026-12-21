'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { t } from '@/lib/i18n';
import { CloseIcon, MenuIcon } from '../icons';
import { BrandMark } from './brand-mark';
import { NAV_ICONS, type NavIconName } from './nav-icons';

export interface PanelLink {
  href: string;
  label: string;
  icon?: NavIconName;
}
export interface PanelGroup {
  label?: string;
  links: PanelLink[];
}

/** The link that best matches the current path (longest prefix), so /admin is not always on. */
export function activeHref(pathname: string, hrefs: string[]): string | null {
  let best: string | null = null;
  for (const h of hrefs)
    if ((pathname === h || pathname.startsWith(`${h}/`)) && (!best || h.length > best.length))
      best = h;
  return best;
}

function NavList({
  groups,
  active,
  onNavigate,
}: {
  groups: PanelGroup[];
  active: string | null;
  onNavigate?: () => void;
}) {
  return (
    <div className="space-y-5">
      {groups.map((g, i) => (
        <div key={g.label ?? i}>
          {g.label && (
            <p className="mb-1.5 px-3 text-[0.68rem] font-bold tracking-[0.14em] text-white/45 uppercase">
              {g.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {g.links.map((l) => {
              const Icon = l.icon ? NAV_ICONS[l.icon] : null;
              const on = l.href === active;
              return (
                <li key={l.href}>
                  <Link
                    href={l.href as Route}
                    onClick={onNavigate}
                    aria-current={on ? 'page' : undefined}
                    className={`group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all ${
                      on
                        ? 'bg-gradient-to-r from-brand-500 to-brand-600 text-white shadow-lg shadow-brand-900/30'
                        : 'text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {Icon && (
                      <Icon
                        className={`size-[1.15rem] shrink-0 ${on ? 'text-white' : 'text-white/55 group-hover:text-brand-300'}`}
                      />
                    )}
                    <span className="truncate">{l.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Staff panel navigation: a dark sidebar on wide screens and a slide-out menu on phones,
 * with the current page highlighted.
 */
export function PanelNav({
  title,
  subtitle,
  logoUrl,
  groups,
}: {
  title: string;
  subtitle?: string;
  /** Uploaded shop logo (D-122), shown on a white tile so it reads on the dark sidebar. */
  logoUrl?: string | null;
  groups: PanelGroup[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const active = activeHref(
    pathname,
    groups.flatMap((g) => g.links.map((l) => l.href)),
  );
  const current = groups.flatMap((g) => g.links).find((l) => l.href === active);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const head = (
    <div className="flex items-center gap-3 px-3">
      {logoUrl ? (
        <span className="shrink-0 rounded-xl bg-white p-1">
          <BrandMark logoUrl={logoUrl} className="h-8 max-w-[6rem]" />
        </span>
      ) : (
        <BrandMark />
      )}
      <div className="min-w-0">
        <p className="font-display text-base leading-tight font-extrabold text-white">{title}</p>
        {subtitle && <p className="truncate text-xs text-white/55">{subtitle}</p>}
      </div>
    </div>
  );

  return (
    <>
      {/* Phones and tablets: a bar with the current page and a menu button. */}
      <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-ink-900 to-accent-900 px-4 py-3 text-white shadow-lift lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="panel-menu"
          className="grid size-9 place-items-center rounded-xl bg-white/10 hover:bg-white/20"
        >
          <MenuIcon className="size-5" />
          <span className="sr-only">{t.panel.menu}</span>
        </button>
        <div className="min-w-0">
          <p className="text-[0.68rem] font-bold tracking-[0.14em] text-white/55 uppercase">
            {title}
          </p>
          <p className="truncate text-sm font-semibold">{current?.label ?? title}</p>
        </div>
      </div>
      <div
        className={`fixed inset-0 z-50 lg:hidden ${open ? 'visible' : 'invisible delay-300'}`}
        aria-hidden={!open}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={t.panel.closeMenu}
          onClick={() => setOpen(false)}
          className={`absolute inset-0 bg-ink-900/50 backdrop-blur-sm transition-opacity duration-300 ${open ? 'opacity-100' : 'opacity-0'}`}
        />
        <nav
          id="panel-menu"
          aria-label={`${title} navigation`}
          className={`absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col gap-6 overflow-y-auto bg-gradient-to-b from-ink-900 via-ink-900 to-accent-900 py-5 pr-3 pl-3 shadow-2xl transition-transform duration-300 ${open ? 'translate-x-0' : '-translate-x-full'}`}
        >
          <div className="flex items-center justify-between">
            {head}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="grid size-9 place-items-center rounded-xl text-white/70 hover:bg-white/10"
              aria-label={t.panel.closeMenu}
            >
              <CloseIcon className="size-5" />
            </button>
          </div>
          <NavList groups={groups} active={active} onNavigate={() => setOpen(false)} />
        </nav>
      </div>

      {/* Wide screens: a sticky sidebar. */}
      <nav
        aria-label={`${title} navigation`}
        className="sticky top-20 hidden max-h-[calc(100vh-6rem)] flex-col gap-6 overflow-y-auto rounded-3xl bg-gradient-to-b from-ink-900 via-ink-900 to-accent-900 p-3 py-5 shadow-lift lg:flex"
      >
        {head}
        <NavList groups={groups} active={active} />
      </nav>
    </>
  );
}

/** Tabs inside a panel page (store location), with the current tab highlighted. */
export function PanelTabs({ tabs, label }: { tabs: PanelLink[]; label: string }) {
  const pathname = usePathname();
  const active = activeHref(
    pathname,
    tabs.map((x) => x.href),
  );
  return (
    <nav
      aria-label={label}
      className="-mx-1 flex gap-1 overflow-x-auto rounded-2xl border border-ink-300/60 bg-white p-1 shadow-card"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon ? NAV_ICONS[tab.icon] : null;
        const on = tab.href === active;
        return (
          <Link
            key={tab.href}
            href={tab.href as Route}
            aria-current={on ? 'page' : undefined}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
              on
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-ink-700 hover:bg-brand-50 hover:text-brand-700'
            }`}
          >
            {Icon && <Icon className="size-4" />}
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
