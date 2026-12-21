import type { ReactNode } from 'react';
import { siteBrand } from '@/server/brand';
import { PanelNav, type PanelGroup } from './panel/panel-nav';

export type { PanelGroup, PanelLink } from './panel/panel-nav';

/**
 * Layout for the staff panels (admin, store): navigation on the left, the page on the right.
 * `data-panel` widens the page and hides the shop footer; `.panel-content` styles tables and
 * headings (globals.css).
 */
export async function PanelShell({
  title,
  subtitle,
  groups,
  links,
  children,
}: {
  title: string;
  subtitle?: string;
  groups?: PanelGroup[];
  links?: { href: string; label: string }[];
  children: ReactNode;
}) {
  const { logoUrl } = await siteBrand();
  return (
    <div className="grid gap-6 lg:grid-cols-[16.5rem_1fr]" data-panel>
      <PanelNav
        title={title}
        subtitle={subtitle}
        logoUrl={logoUrl}
        groups={groups ?? [{ links: links ?? [] }]}
      />
      <div className="panel-content min-w-0">{children}</div>
    </div>
  );
}
