'use client';

import { useCallback, useEffect, useRef, useState, ViewTransition } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, ZoomIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { ProductImage } from './product-image';

const G = t.discover.gallery;

/**
 * Product pictures (D-187): swipe between them on phones, hover to zoom on wide screens,
 * thumbnails, and a full-screen view with arrows, Esc and pinch zoom. The first picture morphs
 * from the product card (shared view-transition name). Without pictures it shows the emoji.
 */
export function ProductGallery({
  productId,
  images,
  emoji,
  name,
}: {
  productId: string;
  images: { src: string; alt: string }[];
  emoji: string;
  name: string;
}) {
  const [index, setIndex] = useState(0);
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const total = images.length;

  // Keep the swipe strip and the chosen thumbnail in step.
  const show = useCallback(
    (i: number) => {
      const n = Math.max(0, Math.min(total - 1, i));
      setIndex(n);
      const el = strip.current;
      if (el) el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
    },
    [total],
  );

  const onScroll = () => {
    const el = strip.current;
    if (!el) return;
    const n = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (n !== index) setIndex(n);
  };

  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false);
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(total - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    document.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
    };
  }, [full, total]);

  const box =
    'group relative aspect-square overflow-hidden rounded-3xl bg-gradient-to-br from-accent-50 via-white to-brand-100 shadow-[var(--shadow-card)] ring-1 ring-ink-300/60';

  if (!total)
    return (
      <ViewTransition name={`product-${productId}`} share="morph" default="none">
        <div
          className={`${box} flex items-center justify-center`}
          data-fly-image
          data-testid="product-gallery"
        >
          <span
            aria-hidden
            className="text-9xl drop-shadow-lg transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-6"
          >
            {emoji}
          </span>
        </div>
      </ViewTransition>
    );

  return (
    <div className="space-y-3" data-testid="product-gallery">
      <ViewTransition name={`product-${productId}`} share="morph" default="none">
        <div className={box} data-fly-image>
          <div
            ref={strip}
            onScroll={onScroll}
            className="flex size-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label={G.label}
            role="region"
          >
            {images.map((img, i) => (
              <button
                key={img.src}
                type="button"
                onClick={() => setFull(true)}
                onMouseMove={(e) => {
                  if (window.matchMedia('(hover: hover)').matches) {
                    const r = e.currentTarget.getBoundingClientRect();
                    setZoom({
                      x: ((e.clientX - r.left) / r.width) * 100,
                      y: ((e.clientY - r.top) / r.height) * 100,
                    });
                  }
                }}
                onMouseLeave={() => setZoom(null)}
                aria-label={G.zoom}
                className="relative size-full shrink-0 snap-center cursor-zoom-in overflow-hidden"
              >
                <span
                  className="absolute inset-0 block transition-transform duration-200 ease-out"
                  style={
                    zoom && i === index
                      ? { transform: 'scale(2.2)', transformOrigin: `${zoom.x}% ${zoom.y}%` }
                      : undefined
                  }
                >
                  <ProductImage
                    src={img.src}
                    alt={img.alt || name}
                    sizes="(min-width: 768px) 50vw, 100vw"
                    priority={i === 0}
                  />
                </span>
              </button>
            ))}
          </div>
          <span className="pointer-events-none absolute top-3 right-3 hidden items-center gap-1 rounded-full bg-white/85 px-2.5 py-1 text-xs font-medium text-ink-700 shadow-sm backdrop-blur group-hover:flex md:flex">
            <ZoomIcon className="size-3.5" />
            {G.hoverZoom}
          </span>
          {total > 1 && (
            <>
              <button
                type="button"
                onClick={() => show(index - 1)}
                disabled={index === 0}
                aria-label={G.prev}
                className="absolute top-1/2 left-3 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-md transition hover:scale-105 disabled:opacity-0 md:grid"
              >
                <ChevronLeftIcon className="size-5" />
              </button>
              <button
                type="button"
                onClick={() => show(index + 1)}
                disabled={index === total - 1}
                aria-label={G.next}
                className="absolute top-1/2 right-3 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-md transition hover:scale-105 disabled:opacity-0 md:grid"
              >
                <ChevronRightIcon className="size-5" />
              </button>
              <div
                className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5 md:hidden"
                aria-hidden
              >
                {images.map((img, i) => (
                  <span
                    key={img.src}
                    className={`h-1.5 rounded-full bg-white shadow transition-all ${i === index ? 'w-5' : 'w-1.5 opacity-60'}`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </ViewTransition>
      {total > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {images.map((img, i) => (
            <li key={img.src}>
              <button
                type="button"
                onClick={() => show(i)}
                aria-label={format(G.show, { n: i + 1, total })}
                aria-current={i === index}
                className={`relative block size-16 overflow-hidden rounded-xl bg-ink-100 ring-2 transition sm:size-20 ${
                  i === index ? 'ring-brand-500' : 'ring-transparent opacity-75 hover:opacity-100'
                }`}
              >
                <ProductImage src={img.src} alt="" sizes="80px" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {full &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={name}
            className="fixed inset-0 z-[90] flex animate-rise flex-col bg-ink-900/95"
            data-testid="gallery-lightbox"
          >
            <div className="flex items-center justify-between p-3 text-white">
              <span className="text-sm">
                {index + 1} / {total}
              </span>
              <button
                type="button"
                onClick={() => setFull(false)}
                aria-label={G.close}
                autoFocus
                className="grid size-11 place-items-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <CloseIcon className="size-5" />
              </button>
            </div>
            <div className="relative flex-1 touch-pinch-zoom">
              <ProductImage
                src={images[index]!.src}
                alt={images[index]!.alt || name}
                sizes="100vw"
                fit="contain"
              />
              {total > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setIndex((i) => Math.max(0, i - 1))}
                    disabled={index === 0}
                    aria-label={G.prev}
                    className="absolute top-1/2 left-3 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:opacity-0"
                  >
                    <ChevronLeftIcon className="size-6" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
                    disabled={index === total - 1}
                    aria-label={G.next}
                    className="absolute top-1/2 right-3 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:opacity-0"
                  >
                    <ChevronRightIcon className="size-6" />
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
