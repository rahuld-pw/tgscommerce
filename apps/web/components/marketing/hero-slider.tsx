'use client';

import { Children, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '../icons';

type Labels = {
  previous: string;
  next: string;
  goTo: string;
  pause: string;
  play: string;
  label: string;
};

/**
 * Carousel shell for server-rendered slides: autoplay every 6 s (off with reduced motion,
 * paused on hover, focus or a hidden tab), arrows, dots and swipe. Off-screen slides are inert.
 */
export function HeroSlider({ children, labels }: { children: ReactNode; labels: Labels }) {
  const slides = Children.toArray(children);
  const n = slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [playing, setPlaying] = useState(true);
  const touch = useRef<number | null>(null);
  const go = useCallback((i: number) => setIndex(((i % n) + n) % n), [n]);

  useEffect(() => {
    if (n < 2 || paused || !playing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % n);
    }, 6000);
    return () => window.clearInterval(id);
  }, [n, paused, playing]);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={labels.label}
      className="relative min-w-0 overflow-hidden rounded-[28px] shadow-[var(--shadow-lift)]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => (touch.current = e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        const start = touch.current;
        const end = e.changedTouches[0]?.clientX;
        touch.current = null;
        if (start == null || end == null || Math.abs(end - start) < 40) return;
        go(index + (end < start ? 1 : -1));
      }}
      data-testid="hero-slider"
    >
      <div
        className="flex transition-transform duration-500 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(-${index * 100}%)` }}
        aria-live={playing && !paused ? 'off' : 'polite'}
      >
        {slides.map((s, i) => (
          <div
            key={i}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} / ${n}`}
            // Every slide fills the height of the tallest one, so its colour reaches the bottom.
            className="flex w-full shrink-0 [&>*]:flex-1"
            inert={i !== index}
          >
            {s}
          </div>
        ))}
      </div>
      {n > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(index - 1)}
            aria-label={labels.previous}
            className="absolute top-1/2 left-3 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink-900 shadow-md backdrop-blur transition hover:bg-white sm:grid"
          >
            <ChevronLeftIcon className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => go(index + 1)}
            aria-label={labels.next}
            className="absolute top-1/2 right-3 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink-900 shadow-md backdrop-blur transition hover:bg-white sm:grid"
          >
            <ChevronRightIcon className="size-5" />
          </button>
          <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-1.5">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => go(i)}
                aria-label={labels.goTo.replace('{n}', String(i + 1))}
                aria-current={i === index ? 'true' : undefined}
                className={`h-2 rounded-full transition-all ${i === index ? 'w-6 bg-white' : 'w-2 bg-white/55 hover:bg-white/80'}`}
              />
            ))}
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? labels.pause : labels.play}
              className="ml-2 grid size-6 place-items-center rounded-full bg-black/25 text-[10px] text-white hover:bg-black/40"
            >
              {playing ? '❚❚' : '▶'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
