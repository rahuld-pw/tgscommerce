import type { ReactNode } from 'react';
import { panelAccess } from '@gk/auth';
import { t } from '@/lib/i18n';
import { siteBrand } from '@/server/brand';
import { currentUser } from '@/server/auth';
import { PanelNav, type PanelGroup } from './panel/panel-nav';
import { PanelTopBar } from './panel/panel-top-bar';

export type { PanelGroup, PanelLink } from './panel/panel-nav';

/**
 * Full-screen layout for the staff panels (admin, partner): a full-height sidebar on the left,
 * a sticky top bar (page title, search, panel switcher, view shop, user) and the page.
 * `data-panel` hides the shop header, footer and tab bar and drops the shop's page width
 * (globals.css); `.panel-content` styles tables and headings.
 */
export async function PanelShell({
  title,
  subtitle,
  groups,
  links,
  search,
  children,
}: {
  title: string;
  subtitle?: string;
  groups?: PanelGroup[];
  links?: { href: string; label: string }[];
  /** A search box in the top bar that sends `?q=` to this page. */
  search?: { action: string; placeholder: string };
  children: ReactNode;
}) {
  const [{ logoUrl, name: shopName }, user] = await Promise.all([siteBrand(), currentUser()]);
  const access = panelAccess(user);
  const switcher = [
    ...(access.admin ? [{ href: '/admin', label: t.nav.admin }] : []),
    ...(access.store ? [{ href: '/store', label: t.nav.store }] : []),
    ...(access.agent ? [{ href: '/agent', label: t.nav.agent }] : []),
  ];
  const all = groups ?? [{ links: links ?? [] }];
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]" data-panel="app">
      {/* The dark column runs the full page height; the nav inside it stays put. */}
      <div className="lg:bg-gradient-to-b lg:from-ink-900 lg:to-accent-900">
        <PanelNav title={title} subtitle={subtitle} logoUrl={logoUrl} groups={all} />
      </div>
      <div className="flex min-w-0 flex-col">
        <PanelTopBar
          title={title}
          groups={all}
          search={search}
          switcher={switcher.length > 1 ? switcher : []}
          shopName={shopName}
          userName={user?.fullName ?? user?.email ?? user?.phone ?? ''}
        />
        <div className="panel-content mx-auto w-full max-w-[90rem] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </div>
      </div>
    </div>
  );
}
