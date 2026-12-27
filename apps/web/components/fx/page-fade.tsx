'use client';

import { usePathname } from 'next/navigation';
import { ViewTransition, type ReactNode } from 'react';

/**
 * Cross-fade shop pages only when the page changes (D-187). Keyed by the path, so a navigation
 * is an exit/enter pair; `default="none"` keeps in-page updates (quick view, cart, filters)
 * from running a full-page transition, which would draw the old page over open dialogs.
 */
export function PageFade({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransition key={pathname} enter="auto" exit="auto" default="none">
      {children}
    </ViewTransition>
  );
}
