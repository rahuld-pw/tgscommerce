'use client';

import { useEffect, useState } from 'react';
import { shelfCardsAction, type ShelfCard } from '@/app/actions/discover';
import { HistoryIcon } from '@/components/icons';
import { t } from '@/lib/i18n';
import { clearViewed, useShelf } from '@/lib/shelf';
import { ProductCard } from './product-card';

const R = t.discover.recent;

/** "Recently viewed" row from the browser's list; prices from the server (D-187). */
export function RecentlyViewed({ exclude }: { exclude?: string }) {
  const items = useShelf('recent');
  const [cards, setCards] = useState<ShelfCard[]>([]);
  const key = items
    .filter((x) => x.id !== exclude)
    .slice(0, 8)
    .map((x) => x.id)
    .join(',');
  useEffect(() => {
    if (!key) return;
    let live = true;
    void shelfCardsAction(key.split(',')).then((c) => live && setCards(c));
    return () => {
      live = false;
    };
  }, [key]);
  const wanted = new Set(key.split(','));
  const shown = key ? cards.filter((c) => wanted.has(c.id)) : [];
  if (!shown.length) return null;
  return (
    <section
      aria-labelledby="recently-viewed"
      data-testid="recently-viewed"
      className="animate-rise"
    >
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2
            id="recently-viewed"
            className="flex items-center gap-2 text-2xl font-bold text-ink-900"
          >
            <HistoryIcon className="size-6 text-brand-600" />
            {R.title}
          </h2>
          <p className="mt-1 text-sm text-ink-500">{R.intro}</p>
        </div>
        <button
          type="button"
          onClick={clearViewed}
          className="text-sm font-semibold text-brand-700 hover:underline"
        >
          {R.clear}
        </button>
      </div>
      <ul className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0 [&>li]:w-[46%] [&>li]:shrink-0 [&>li]:snap-start sm:[&>li]:w-[31%] lg:[&>li]:w-[23.5%]">
        {shown.map((p) => (
          <li key={p.id}>
            <ProductCard product={p} imageUrl={p.imageUrl} />
          </li>
        ))}
      </ul>
    </section>
  );
}
