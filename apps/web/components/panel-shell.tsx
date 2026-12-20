import type { ReactNode } from 'react';
import { PanelNav, type PanelGroup } from './panel/panel-nav';

export type { PanelGroup, PanelLink } from './panel/panel-nav';

/**
 * Layout for the staff panels (admin, store): navigation on the left, the page on the right.
 * `data-panel` widens the page and hides the shop footer; `.panel-content` styles tables and
 * headings (globals.css).
 */
export function PanelShell({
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
  return (
    <div className="grid gap-6 lg:grid-cols-[16.5rem_1fr]" data-panel>
      <PanelNav title={title} subtitle={subtitle} groups={groups ?? [{ links: links ?? [] }]} />
      <div className="panel-content min-w-0">{children}</div>
    </div>
  );
}
