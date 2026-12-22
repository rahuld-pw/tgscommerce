'use client';

import { type ReactNode, useEffect, useRef } from 'react';

/**
 * A list that moves itself one item at a time, like the slider, and loops back to the start
 * (D-145, D-147): upwards on wide screens (a column beside the slider), sideways on phones (a
 * row under it). It runs only when the items overflow, pauses while hovered, focused or touched,
 * and stays still for reduced motion. Scrollbars are hidden; wheel, trackpad and swipe still work.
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
    // A swipe pauses the row for a while so it doesn't jump away under the thumb.
    let touchedAt = 0;
    const touched = () => (touchedAt = Date.now());
    el.addEventListener('touchstart', touched, { passive: true });

    const timer = window.setInterval(() => {
      if (paused || still.matches || document.hidden) return;
      if (Date.now() - touchedAt < intervalMs * 2) return;
      const items = [...el.children] as HTMLElement[];
      if (wide.matches) {
        if (el.scrollHeight <= el.clientHeight + 1) return;
        const top = el.scrollTop;
        // The first item whose top is below the current position, else back to the start.
        // Positions are relative to the list (it is `relative`), measured from the first item.
        const pad = items[0] ? items[0].offsetTop : 0;
        const next = items.find((li) => li.offsetTop - pad > top + 4);
        const atEnd = top + el.clientHeight >= el.scrollHeight - 4;
        el.scrollTo({
          top: atEnd || !next ? 0 : next.offsetTop - pad,
          behavior: 'smooth',
        });
      } else {
        if (el.scrollWidth <= el.clientWidth + 1) return;
        const left = el.scrollLeft;
        const pad = items[0] ? items[0].offsetLeft : 0;
        const next = items.find((li) => li.offsetLeft - pad > left + 4);
        const atEnd = left + el.clientWidth >= el.scrollWidth - 4;
        el.scrollTo({ left: atEnd || !next ? 0 : next.offsetLeft - pad, behavior: 'smooth' });
      }
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
      el.removeEventListener('mouseenter', pause);
      el.removeEventListener('mouseleave', resume);
      el.removeEventListener('focusin', pause);
      el.removeEventListener('focusout', resume);
      el.removeEventListener('touchstart', touched);
    };
  }, [intervalMs]);

  return (
    <ul ref={ref} className={className}>
      {children}
    </ul>
  );
}
