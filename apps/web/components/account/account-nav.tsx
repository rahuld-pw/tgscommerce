'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';

/** Pill tabs across the account pages; scrolls sideways on phones. */
export function AccountNav({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Account" className="-mx-3 overflow-x-auto px-3 pb-1">
      <ul className="flex w-max gap-2">
        {links.map((l) => {
          const on = l.href === '/account' ? path === '/account' : path.startsWith(l.href);
          return (
            <li key={l.href}>
              <Link
                href={l.href as Route}
                aria-current={on ? 'page' : undefined}
                className={`inline-flex h-9 items-center rounded-full px-4 text-sm font-medium transition ${
                  on
                    ? 'bg-ink-900 text-white shadow-sm'
                    : 'bg-white text-ink-700 ring-1 ring-ink-300/70 hover:ring-brand-400'
                }`}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
