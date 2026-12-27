'use client';

import { useState } from 'react';
import { SearchIcon } from '@/components/icons';
import { t } from '@/lib/i18n';

/** Filters the school tiles below it as the shopper types (they stay links without JavaScript). */
export function SchoolFilter({ children }: { children: React.ReactNode }) {
  const [q, setQ] = useState('');
  const F = t.discover.finder;
  return (
    <div className="space-y-4">
      <label className="relative block max-w-md">
        <span className="sr-only">{F.searchSchool}</span>
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-500" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={F.searchSchool}
          className="h-12 w-full rounded-2xl border border-ink-300 bg-white pl-10 text-base focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none"
        />
      </label>
      <div
        className="[&_[data-school]]:transition-opacity"
        style={{ ['--q' as string]: q }}
        ref={(el) => {
          if (!el) return;
          const v = q.trim().toLowerCase();
          let shown = 0;
          for (const li of el.querySelectorAll<HTMLElement>('[data-school]')) {
            const hit = !v || (li.dataset.school ?? '').includes(v);
            li.hidden = !hit;
            if (hit) shown++;
          }
          const none = el.querySelector<HTMLElement>('[data-none]');
          if (none) none.hidden = shown > 0;
        }}
      >
        {children}
      </div>
    </div>
  );
}
