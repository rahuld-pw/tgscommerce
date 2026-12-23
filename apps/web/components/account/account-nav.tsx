'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { ACCOUNT_ICONS, type AccountLink } from '@/components/account/account-icons';
import { t } from '@/lib/i18n';

/**
 * Account menu (D-149): a sticky list with icons on wide screens, pill tabs that scroll
 * sideways on phones.
 */
export function AccountNav({ links }: { links: AccountLink[] }) {
  const path = usePathname();
  const ref = useRef<HTMLElement>(null);
  // Phones: bring the current page's pill into view in the sideways row.
  useEffect(() => {
    const nav = ref.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2 });
  }, [path]);
  return (
    <nav
      ref={ref}
      aria-label={t.account.menu}
      className="relative -mx-4 overflow-x-auto px-4 pb-1 lg:mx-0 lg:overflow-visible lg:px-0 [scrollbar-width:none]"
    >
      <ul className="flex w-max gap-2 lg:w-auto lg:flex-col lg:gap-1 lg:rounded-3xl lg:bg-white lg:p-2 lg:shadow-card lg:ring-1 lg:ring-ink-300/60">
        {links.map((l) => {
          const on = l.href === '/account' ? path === '/account' : path.startsWith(l.href);
          const Icon = ACCOUNT_ICONS[l.icon];
          return (
            <li key={l.href}>
              <Link
                href={l.href as Route}
                aria-current={on ? 'page' : undefined}
                className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition lg:flex lg:h-11 lg:rounded-2xl ${
                  on
                    ? 'bg-ink-900 text-white shadow-sm lg:bg-brand-50 lg:text-brand-800 lg:shadow-none lg:ring-1 lg:ring-brand-200'
                    : 'bg-white text-ink-700 ring-1 ring-ink-300/70 hover:text-ink-900 hover:ring-brand-400 lg:ring-0 lg:hover:bg-canvas'
                }`}
              >
                <Icon className={`size-4 ${on ? 'lg:text-brand-600' : 'text-ink-500'}`} />
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
