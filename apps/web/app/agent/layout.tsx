import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';
import { t } from '@/lib/i18n';
import { requirePanel } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

/** Delivery agents' panel in the full-screen shell (D-146); pages stay phone-width. */
export default async function AgentLayout({ children }: { children: ReactNode }) {
  const user = await requirePanel('agent', '/agent');
  return (
    <PanelShell
      title={t.nav.agent}
      subtitle={user.fullName ?? user.email ?? user.phone ?? undefined}
      groups={[
        {
          label: t.panel.groups.today,
          links: [{ href: '/agent', label: t.agent.dashboard, icon: 'truck' }],
        },
      ]}
    >
      <div className="mx-auto max-w-2xl">{children}</div>
    </PanelShell>
  );
}
