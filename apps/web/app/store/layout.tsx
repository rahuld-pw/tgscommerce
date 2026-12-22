import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { requirePanel } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

/** The store panel has one store at a time: its tabs live in `[loc]/layout.tsx`, no sidebar. */
export default async function StoreLayout({ children }: { children: ReactNode }) {
  await requirePanel('store', '/store');
  return (
    <div className="panel-content min-w-0" data-panel>
      {children}
    </div>
  );
}
