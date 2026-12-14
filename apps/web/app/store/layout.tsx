import type { ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';
import { requirePanel } from '@/server/auth';

export const dynamic = 'force-dynamic';

export default async function StoreLayout({ children }: { children: ReactNode }) {
  await requirePanel('store', '/store');
  return (
    <PanelShell title="Store" links={[{ href: '/store', label: 'Overview' }]}>
      {children}
    </PanelShell>
  );
}
