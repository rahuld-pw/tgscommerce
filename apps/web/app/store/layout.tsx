import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { requirePanel } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

/**
 * The store panel: `/store` (location picker) and `[loc]/layout.tsx` each render the
 * full-screen `PanelShell`, because the sidebar depends on the chosen location (D-142).
 */
export default async function StoreLayout({ children }: { children: ReactNode }) {
  await requirePanel('store', '/store');
  return <>{children}</>;
}
