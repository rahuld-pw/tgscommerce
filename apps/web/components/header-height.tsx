'use client';

import { useEffect, useRef } from 'react';

/**
 * Publishes the sticky header's height as `--gk-header-h`, so bars that stick under it (the
 * listing toolbar) line up on every screen size, including when the header wraps.
 */
export function HeaderHeight() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const header = ref.current?.closest('header');
    if (!header) return;
    const set = () =>
      document.documentElement.style.setProperty(
        '--gk-header-h',
        `${Math.round(header.getBoundingClientRect().height)}px`,
      );
    set();
    const ro = new ResizeObserver(set);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);
  return <span ref={ref} hidden />;
}
