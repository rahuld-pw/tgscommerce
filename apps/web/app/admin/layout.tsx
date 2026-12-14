import type { ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';
import { requirePanel } from '@/server/auth';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requirePanel('admin', '/admin');
  return (
    <PanelShell title="Admin" links={[{ href: '/admin', label: 'Dashboard' }]}>
      {children}
    </PanelShell>
  );
}
