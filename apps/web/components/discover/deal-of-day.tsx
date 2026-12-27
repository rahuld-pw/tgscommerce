'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ProductCard as Card } from '@gk/core';
import { placeholderEmoji, productHref } from '@/components/catalog/product-card';
import { ProductImage } from '@/components/catalog/product-image';
import { QuickAdd } from '@/components/cart/quick-add';
import { ArrowRightIcon, FlameIcon } from '@/components/icons';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const D = t.discover.deal;

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Deal of the day strip with a live countdown (D-187). Price and end come from the server. */
export function DealOfDay({
  product,
  imageUrl,
  endsAt,
  now: initialNow,
}: {
  product: Card & { imageUrl?: string | null };
  imageUrl: string | null;
  endsAt: string;
  now: string;
}) {
  const end = new Date(endsAt).getTime();
  const [now, setNow] = useState(() => new Date(initialNow).getTime());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = parts(end - now);
  const price = product.offer?.pricePaise ?? product.pricePaise;
  const pct =
    product.mrpPaise > price
      ? Math.round(((product.mrpPaise - price) / product.mrpPaise) * 100)
      : 0;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <section
      aria-labelledby="deal-of-day"
      data-reveal
      data-testid="deal-of-day"
      data-fly-source
      className="relative overflow-hidden rounded-[28px] bg-gradient-to-r from-rose-600 via-orange-500 to-amber-400 p-1 shadow-[var(--shadow-lift)]"
    >
      <div className="relative grid items-center gap-5 rounded-[24px] bg-ink-900 p-5 text-white sm:grid-cols-[auto_1fr_auto] sm:p-6">
        <span
          aria-hidden
          className="pointer-events-none absolute -top-20 -left-16 size-56 rounded-full bg-orange-500/30 blur-3xl"
        />
        <Link
          href={productHref(product)}
          className="relative mx-auto grid size-32 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br from-amber-100 to-orange-200 text-6xl ring-4 ring-white/10 sm:size-36"
          data-fly-image
        >
          {imageUrl ? (
            <ProductImage src={imageUrl} alt="" sizes="144px" />
          ) : (
            <span aria-hidden className="animate-[gk-float_4s_ease-in-out_infinite]">
              {placeholderEmoji(product)}
            </span>
          )}
          {pct > 0 && (
            <span className="absolute top-2 left-2 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-extrabold">
              −{pct}%
            </span>
          )}
        </Link>
        <div className="relative space-y-2 text-center sm:text-left">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wide text-amber-300 uppercase">
            <FlameIcon className="size-4" />
            <span id="deal-of-day">{D.title}</span>
          </p>
          <Link
            href={productHref(product)}
            className="block font-display text-xl font-extrabold hover:underline sm:text-2xl"
          >
            {product.name}
          </Link>
          <p className="flex flex-wrap items-baseline justify-center gap-2 sm:justify-start">
            <span className="text-3xl font-extrabold text-amber-300">{formatInr(price)}</span>
            {product.mrpPaise > price && (
              <span className="text-white/60 line-through">{formatInr(product.mrpPaise)}</span>
            )}
            {pct > 0 && (
              <span className="text-sm font-bold text-emerald-300">{format(D.off, { pct })}</span>
            )}
          </p>
        </div>
        <div className="relative space-y-3 text-center">
          <p className="text-xs font-semibold tracking-wide text-white/60 uppercase">{D.endsIn}</p>
          <div
            className="flex justify-center gap-2"
            role="timer"
            aria-live="off"
            suppressHydrationWarning
          >
            {[
              [left.h, D.hours],
              [left.m, D.minutes],
              [left.s, D.seconds],
            ].map(([v, u]) => (
              <span
                key={u as string}
                className="grid w-14 rounded-xl bg-white/10 py-2 ring-1 ring-white/15"
              >
                <span
                  className="font-mono text-2xl font-extrabold tabular-nums"
                  suppressHydrationWarning
                >
                  {pad(v as number)}
                </span>
                <span className="text-[10px] text-white/60 uppercase">{u as string}</span>
              </span>
            ))}
          </div>
          <div className="mx-auto w-48">
            {product.quickAddSkuId ? (
              <QuickAdd skuId={product.quickAddSkuId} name={product.name} />
            ) : (
              <Link
                href={productHref(product)}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-amber-400 text-sm font-bold text-ink-900 hover:bg-amber-300"
              >
                {D.grab}
                <ArrowRightIcon className="size-4" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
