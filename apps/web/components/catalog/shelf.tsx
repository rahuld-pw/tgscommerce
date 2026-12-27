'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CloseIcon, CompareIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import {
  clearCompare,
  COMPARE_MAX,
  rememberViewed,
  type ShelfItem,
  toggleCompare,
  useShelf,
} from '@/lib/shelf';

const C = t.discover.compare;

/** Put the product on the "Recently viewed" list (no output). */
export function TrackView(item: ShelfItem) {
  useEffect(() => {
    rememberViewed(item);
    // Only when the product changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);
  return null;
}

/** "Compare" toggle on a product page (up to three products). */
export function CompareButton(item: ShelfItem) {
  const list = useShelf('compare');
  const [full, setFull] = useState(false);
  const on = list.some((x) => x.id === item.id);
  return (
    <div className="relative">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => setFull(!toggleCompare(item))}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition ${
          on
            ? 'border-accent-500 bg-accent-50 text-accent-700'
            : 'border-ink-300 bg-white text-ink-700 hover:border-accent-500 hover:text-accent-700'
        }`}
        data-testid="compare-toggle"
      >
        <CompareIcon className="size-4" />
        {on ? C.added : C.add}
      </button>
      {full && (
        <p
          role="alert"
          className="absolute top-full right-0 z-20 mt-2 w-60 rounded-xl bg-ink-900 p-3 text-xs text-white shadow-lg"
        >
          {C.full}
        </p>
      )}
    </div>
  );
}

/** Floating tray with the products picked for comparison; hidden on the compare page itself. */
export function CompareTray() {
  const list = useShelf('compare');
  const pathname = usePathname();
  if (
    !list.length ||
    pathname === '/compare' ||
    /^\/(admin|store|agent|partner|checkout)/.test(pathname)
  )
    return null;
  return (
    <div
      className="fixed bottom-20 left-1/2 z-30 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 animate-rise md:bottom-6"
      data-testid="compare-tray"
    >
      <div className="flex items-center gap-2 rounded-2xl bg-ink-900 p-2 pl-3 text-white shadow-[0_20px_50px_-15px_rgb(28_25_23/0.6)]">
        <CompareIcon className="size-5 shrink-0 text-accent-100" />
        <ul className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {list.map((x) => (
            <li
              key={x.id}
              className="flex shrink-0 items-center gap-1 rounded-full bg-white/10 py-1 pr-1 pl-2.5 text-xs"
            >
              <span className="max-w-28 truncate">{x.name}</span>
              <button
                type="button"
                onClick={() => toggleCompare(x)}
                aria-label={`${C.remove}: ${x.name}`}
                className="grid size-5 place-items-center rounded-full hover:bg-white/20"
              >
                <CloseIcon className="size-3" />
              </button>
            </li>
          ))}
        </ul>
        <span className="hidden text-xs text-white/60 sm:inline">
          {format(C.tray, { n: list.length })}
        </span>
        <button
          type="button"
          onClick={clearCompare}
          className="text-xs text-white/70 hover:text-white"
        >
          {C.clear}
        </button>
        <Link
          href={`/compare?p=${list.map((x) => x.slug).join(',')}` as Route}
          aria-disabled={list.length < 2}
          className={`h-9 shrink-0 rounded-xl px-4 text-sm leading-9 font-bold ${
            list.length < 2
              ? 'pointer-events-none bg-white/20 text-white/60'
              : 'bg-accent-500 text-white hover:bg-accent-600'
          }`}
        >
          {C.go}
        </Link>
      </div>
    </div>
  );
}

export { COMPARE_MAX };
