'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Fades sections marked `data-reveal` in as they scroll into view (D-187). Content is visible
 * without JavaScript: the hidden state only applies once this has put `gk-reveal` on <html>.
 */
export function RevealOnScroll() {
  const pathname = usePathname();
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('gk-reveal');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.setAttribute('data-revealed', '');
            io.unobserve(e.target);
          }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 },
    );
    const scan = () => {
      for (const el of document.querySelectorAll('[data-reveal]:not([data-revealed])')) {
        // Already on screen at load: show at once rather than animating the first view.
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 0.9 && r.bottom > 0 && !el.hasAttribute('data-watch'))
          el.setAttribute('data-revealed', '');
        else {
          el.setAttribute('data-watch', '');
          io.observe(el);
        }
      }
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname]);
  return null;
}
