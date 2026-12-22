'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useCallback, useEffect, useId, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { type QuickViewData, quickViewAction } from '@/app/actions/quick-view';
import { CART_OPEN_EVENT } from '@/components/cart/cart-drawer';
import { format, t } from '@/lib/i18n';
import { ArrowRightIcon, CloseIcon, EyeIcon } from '../icons';
import { ProductImage } from './product-image';
import { VariantPicker } from './variant-picker';

/**
 * "Quick view" on a product card: the product's picture, options, price, availability and
 * Add to cart in a modal (a bottom sheet on phones), without leaving the listing (D-142).
 * Adding opens the cart drawer, so the modal closes then.
 */
export function QuickView({ slug, name, emoji }: { slug: string; name: string; emoji: string }) {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [data, setData] = useState<QuickViewData | null | undefined>(undefined);
  const [pending, start] = useTransition();
  const trigger = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  const show = () => {
    setRendered(true);
    // Let the closed state paint first so the panel slides in.
    requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
    // Reload on every open: stock and offers may have changed since the last look.
    start(async () => {
      setData(await quickViewAction(slug));
    });
  };
  const hide = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('keydown', onKey);
    window.addEventListener(CART_OPEN_EVENT, hide);
    const { overflow, paddingRight } = document.body.style;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener(CART_OPEN_EVENT, hide);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [open, hide]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={show}
        aria-label={format(t.catalog.quickViewLabel, { name })}
        data-testid="quick-view"
        className="grid size-9 place-items-center rounded-full bg-white/90 text-ink-700 shadow-md ring-1 ring-ink-300/60 backdrop-blur transition hover:scale-105 hover:text-brand-700 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
      >
        <EyeIcon className="size-[1.1rem]" />
      </button>
      {rendered &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 overflow-hidden transition-[visibility] ${open ? 'visible' : 'invisible delay-300'}`}
            aria-hidden={!open}
            onTransitionEnd={() => !open && setRendered(false)}
          >
            <button
              type="button"
              tabIndex={-1}
              aria-label={t.catalog.closeQuickView}
              onClick={hide}
              className={`absolute inset-0 bg-ink-900/45 transition-opacity duration-300 ease-out ${open ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              data-testid="quick-view-dialog"
              className={`absolute inset-x-0 bottom-0 flex max-h-[88vh] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl transition duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform motion-reduce:transition-none md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[85vh] md:w-[min(56rem,92vw)] md:rounded-3xl ${
                open
                  ? 'translate-y-0 md:-translate-x-1/2 md:-translate-y-1/2 md:scale-100 md:opacity-100'
                  : 'translate-y-full md:-translate-x-1/2 md:-translate-y-[45%] md:scale-95 md:opacity-0'
              }`}
            >
              <span
                aria-hidden
                className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-ink-300 md:hidden"
              />
              <button
                ref={closeBtn}
                type="button"
                onClick={hide}
                aria-label={t.catalog.closeQuickView}
                className="absolute top-3 right-3 z-10 grid size-10 place-items-center rounded-full bg-white/90 text-ink-700 shadow-sm ring-1 ring-ink-300/60 hover:bg-ink-100"
              >
                <CloseIcon className="size-5" />
              </button>
              <div className="overflow-y-auto overscroll-contain p-4 pt-3 sm:p-6">
                {data === undefined || pending ? (
                  <div className="grid gap-5 md:grid-cols-2" aria-busy="true">
                    <div className="aspect-square animate-pulse rounded-2xl bg-ink-100" />
                    <div className="space-y-3">
                      <div className="h-4 w-24 animate-pulse rounded bg-ink-100" />
                      <div className="h-7 w-3/4 animate-pulse rounded bg-ink-100" />
                      <div className="h-24 animate-pulse rounded-2xl bg-ink-100" />
                      <p className="sr-only">{t.common.loading}</p>
                    </div>
                  </div>
                ) : data === null ? (
                  <p className="py-10 text-center text-ink-700" id={titleId}>
                    {t.catalog.quickViewMissing}
                  </p>
                ) : (
                  <div className="grid gap-5 md:grid-cols-2 md:gap-7">
                    <div className="relative mx-auto flex aspect-square w-full max-w-72 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-accent-50 via-white to-brand-100 ring-1 ring-ink-300/60 md:max-w-none">
                      {data.imageUrl ? (
                        <ProductImage
                          src={data.imageUrl}
                          alt={data.imageAlt}
                          sizes="(min-width: 768px) 28rem, 18rem"
                        />
                      ) : (
                        <span aria-hidden className="text-8xl drop-shadow-lg">
                          {emoji}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-3">
                      <p className="text-xs font-bold tracking-wide text-brand-700 uppercase">
                        {data.categoryName}
                      </p>
                      <h2
                        id={titleId}
                        className="pr-10 font-display text-xl leading-tight font-extrabold text-ink-900 sm:text-2xl"
                      >
                        {data.name}
                      </h2>
                      {data.schools.length > 0 && (
                        <p className="text-sm text-ink-500">
                          {t.catalog.schools}: {data.schools.join(', ')}
                        </p>
                      )}
                      <VariantPicker
                        skus={data.skus}
                        optionAxes={data.optionAxes}
                        availability={data.availability}
                        pincode={data.pincode}
                        preferPickup={data.preferPickup}
                      />
                      {data.description && (
                        <p className="line-clamp-4 text-sm whitespace-pre-line text-ink-700">
                          {data.description}
                        </p>
                      )}
                      <Link
                        href={`/p/${data.slug}` as Route}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
                      >
                        {t.catalog.fullDetails}
                        <ArrowRightIcon className="size-4" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
