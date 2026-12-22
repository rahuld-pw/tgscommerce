import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';
import { t } from '@/lib/i18n';
import { requirePanel } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

export default async function PartnerLayout({ children }: { children: ReactNode }) {
  const user = await requirePanel('partner', '/partner');
  return (
    <PanelShell
      title={t.growth.nav.partner}
      subtitle={user.fullName ?? user.email ?? undefined}
      groups={[
        {
          label: t.panel.groups.overview,
          links: [{ href: '/partner', label: t.growth.partner.title, icon: 'chart' }],
        },
      ]}
    >
      {children}
    </PanelShell>
  );
}
