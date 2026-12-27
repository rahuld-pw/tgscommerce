'use client';

import { useEffect, useState } from 'react';
import { formatInr } from '@/lib/catalog-format';
import { setFlySource } from '@/lib/fx';
import { t } from '@/lib/i18n';

const S = t.discover.sticky;

/**
 * A bar that slides up once the real "Add to cart" form has scrolled away (D-187). Its button
 * presses that form's own button, so the size, pickup choice and the server checks stay the
 * same; with nothing chosen yet it scrolls back to the options.
 */
export function StickyBuyBar({
  name,
  emoji,
  imageUrl,
  pricePaise,
  mrpPaise,
}: {
  name: string;
  emoji: string;
  imageUrl: string | null;
  pricePaise: number;
  mrpPaise: number;
}) {
  const [shown, setShown] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const form = document.querySelector<HTMLFormElement>('[data-testid="add-to-cart"]');
    if (!form) return;
    const io = new IntersectionObserver(([e]) => {
      if (e) setShown(!e.isIntersecting && e.boundingClientRect.top < 0);
    });
    io.observe(form);
    const check = () => {
      const b = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      setReady(!!b && !b.disabled);
    };
    check();
    const mo = new MutationObserver(check);
    mo.observe(form, { attributes: true, childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  const press = (e: React.MouseEvent<HTMLButtonElement>) => {
    const form = document.querySelector<HTMLFormElement>('[data-testid="add-to-cart"]');
    const b = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (b && !b.disabled) {
      setFlySource(e.currentTarget);
      b.click();
    } else form?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div
      aria-hidden={!shown}
      inert={!shown}
      className={`fixed inset-x-0 bottom-16 z-30 px-3 transition-all duration-300 md:bottom-4 ${
        shown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'
      }`}
      data-testid="sticky-buy-bar"
    >
      <div className="mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-ink-300/60 bg-white/95 p-2 pl-3 shadow-[0_20px_50px_-20px_rgb(28_25_23/0.45)] backdrop-blur">
        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-accent-50 to-brand-100 text-2xl">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- tiny thumbnail
            <img src={imageUrl} alt="" className="size-full object-cover" />
          ) : (
            <span aria-hidden>{emoji}</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink-900">{name}</span>
          <span className="text-sm font-bold text-ink-900">{formatInr(pricePaise)}</span>
          {mrpPaise > pricePaise && (
            <span className="ml-1.5 text-xs text-ink-500 line-through">{formatInr(mrpPaise)}</span>
          )}
        </span>
        <button
          type="button"
          onClick={press}
          className="h-11 shrink-0 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 active:scale-[0.98]"
        >
          {ready ? S.add : S.choose}
        </button>
      </div>
    </div>
  );
}
