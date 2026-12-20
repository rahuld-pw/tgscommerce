import type { ReactNode } from 'react';
import { requirePanel } from '@/server/auth';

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
