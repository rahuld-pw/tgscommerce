'use client';

import { useEffect } from 'react';

/** The glass cards in globals.css ("Ambient light and glass"); keep the two in step. */
const GLASS =
  '.gk-glass-card, .shadow-card.bg-white, .bg-white[class*="shadow-[var(--shadow-card)]"]';

/**
 * Moves a soft warm light over the glass card under a mouse pointer (D-208): sets
 * --gk-mx / --gk-my on that card only, once per frame. Off for touch screens, reduced motion
 * and the staff panels.
 */
export function AmbientLight() {
  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!fine.matches || still.matches) return;
    let lit: HTMLElement | null = null;
    let frame = 0;
    let x = 0;
    let y = 0;
    const clear = () => {
      lit?.style.removeProperty('--gk-mx');
      lit?.style.removeProperty('--gk-my');
      lit = null;
    };
    const paint = () => {
      frame = 0;
      if (!lit) return;
      const r = lit.getBoundingClientRect();
      lit.style.setProperty('--gk-mx', `${Math.round(x - r.left)}px`);
      lit.style.setProperty('--gk-my', `${Math.round(y - r.top)}px`);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target instanceof Element ? e.target : null;
      const card = target?.closest<HTMLElement>(GLASS) ?? null;
      if (card && card.closest('[data-panel]')) return;
      if (card !== lit) clear();
      lit = card;
      x = e.clientX;
      y = e.clientY;
      if (lit && !frame) frame = requestAnimationFrame(paint);
    };
    document.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', clear);
    return () => {
      document.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', clear);
      if (frame) cancelAnimationFrame(frame);
      clear();
    };
  }, []);
  return null;
}
