import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { DomainError, inventoryLocation } from '@gk/core';
import { PinIcon } from '@/components/icons';
import { type PanelLink } from '@/components/panel-shell';
import { PanelTabs } from '@/components/panel/panel-nav';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function LocationLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ loc: string }>;
}) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const location = await inventoryLocation(ctx, loc).catch((e: unknown) => {
    if (e instanceof DomainError) notFound();
    throw e;
  });
  const base = `/store/${loc}`;
  const tabs: PanelLink[] = [
    { href: `${base}/today`, label: t.growth.nav.today, icon: 'home' },
    { href: `${base}/orders`, label: t.fulfilment.orders, icon: 'box' },
    { href: `${base}/pickup`, label: t.fulfilment.pickupDesk, icon: 'store' },
    { href: `${base}/returns`, label: t.fulfilment.returns, icon: 'return' },
    { href: base, label: t.inventory.stock, icon: 'warehouse' },
    { href: `${base}/reorder`, label: t.inventory.reorder, icon: 'alert' },
    { href: `${base}/transfers`, label: t.inventory.transfers, icon: 'transfer' },
    { href: `${base}/counts`, label: t.inventory.counts, icon: 'list' },
    { href: `${base}/receive`, label: t.inventory.receive, icon: 'upload' },
    { href: `${base}/kits`, label: t.inventory.kits, icon: 'kit' },
    { href: `${base}/movements`, label: t.inventory.movements, icon: 'chart' },
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-accent-500 to-accent-700 text-white shadow-sm">
          <PinIcon className="size-5" />
        </span>
        <div>
          <p className="text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
            {location.code} · {location.city}
          </p>
          <p className="font-display text-xl font-extrabold" data-testid="store-location">
            {location.name}
          </p>
        </div>
      </div>
      <PanelTabs tabs={tabs} label={t.inventory.title} />
      {children}
    </div>
  );
}
