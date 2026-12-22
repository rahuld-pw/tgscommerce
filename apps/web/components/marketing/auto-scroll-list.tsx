'use client';

import { type ReactNode, useEffect, useRef } from 'react';

/**
 * A list that scrolls itself upwards one item at a time, like the slider beside it, and loops
 * back to the top (D-145). It runs only on wide screens and only when the items overflow; it
 * pauses while hovered or focused and stays still for reduced motion. The scrollbar is hidden,
 * but a wheel or trackpad still scrolls it.
 */
export function AutoScrollList({
  className,
  children,
  intervalMs = 3500,
}: {
  className: string;
  children: ReactNode;
  intervalMs?: number;
}) {
  const ref = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wide = window.matchMedia('(min-width: 1024px)');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let paused = false;
    const pause = () => (paused = true);
    const resume = () => (paused = false);
    el.addEventListener('mouseenter', pause);
    el.addEventListener('mouseleave', resume);
    el.addEventListener('focusin', pause);
    el.addEventListener('focusout', resume);

    const timer = window.setInterval(() => {
      if (paused || !wide.matches || still.matches || document.hidden) return;
      if (el.scrollHeight <= el.clientHeight + 1) return;
      const items = [...el.children] as HTMLElement[];
      const top = el.scrollTop;
      // The first item whose top is below the current position, else back to the start.
      const next = items.find((li) => li.offsetTop - el.offsetTop > top + 4);
      const atEnd = top + el.clientHeight >= el.scrollHeight - 4;
      el.scrollTo({ top: atEnd || !next ? 0 : next.offsetTop - el.offsetTop, behavior: 'smooth' });
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
      el.removeEventListener('mouseenter', pause);
      el.removeEventListener('mouseleave', resume);
      el.removeEventListener('focusin', pause);
      el.removeEventListener('focusout', resume);
    };
  }, [intervalMs]);

  return (
    <ul ref={ref} className={className}>
      {children}
    </ul>
  );
}
