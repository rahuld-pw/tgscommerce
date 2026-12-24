import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { DomainError, inventoryLocation, inventoryLocations } from '@gk/core';
import { PinIcon } from '@/components/icons';
import { type PanelGroup, PanelShell } from '@/components/panel-shell';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

/** One store's panel: its pages in the sidebar, grouped by the desk work and the stock work. */
export default async function LocationLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ loc: string }>;
}) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const [location, all] = await Promise.all([
    inventoryLocation(ctx, loc).catch((e: unknown) => {
      if (e instanceof DomainError) notFound();
      throw e;
    }),
    inventoryLocations(ctx),
  ]);
  const base = `/store/${loc}`;
  const g = t.panel.groups;
  const groups: PanelGroup[] = [
    {
      label: g.desk,
      links: [
        { href: `${base}/today`, label: t.growth.nav.today, icon: 'home' },
        { href: `${base}/orders`, label: t.fulfilment.orders, icon: 'box' },
        { href: `${base}/pickup`, label: t.fulfilment.pickupDesk, icon: 'store' },
        { href: `${base}/counter`, label: t.counter.nav, icon: 'wallet' },
        { href: `${base}/help`, label: t.help.staff.nav, icon: 'bell' },
        { href: `${base}/queue`, label: t.queue.nav, icon: 'ticket' },
        { href: `${base}/exchanges`, label: t.exchanges.nav, icon: 'transfer' },
        { href: `${base}/returns`, label: t.fulfilment.returns, icon: 'return' },
        { href: `${base}/till`, label: t.till.nav, icon: 'wallet' },
        { href: `${base}/performance`, label: t.performance.nav, icon: 'chart' },
      ],
    },
    {
      label: g.stock,
      links: [
        { href: base, label: t.inventory.stock, icon: 'warehouse' },
        { href: `${base}/reorder`, label: t.inventory.reorder, icon: 'alert' },
        { href: `${base}/purchase-orders`, label: t.purchaseOrders.nav, icon: 'list' },
        { href: `${base}/pack-ahead`, label: t.packAhead.nav, icon: 'kit' },
        { href: `${base}/transfers`, label: t.inventory.transfers, icon: 'transfer' },
        { href: `${base}/balance`, label: t.balance.nav, icon: 'layers' },
        { href: `${base}/counts`, label: t.inventory.counts, icon: 'list' },
        { href: `${base}/write-offs`, label: t.writeOffs.nav, icon: 'return' },
        { href: `${base}/receive`, label: t.inventory.receive, icon: 'upload' },
        { href: `${base}/kits`, label: t.inventory.kits, icon: 'kit' },
        { href: `${base}/movements`, label: t.inventory.movements, icon: 'chart' },
      ],
    },
    ...(all.length > 1
      ? [
          {
            label: g.locations,
            links: [{ href: '/store', label: t.panel.allLocations, icon: 'pin' as const }],
          },
        ]
      : []),
  ];
  return (
    <PanelShell
      title={t.panel.store}
      subtitle={`${location.code} · ${location.city}`}
      groups={groups}
      search={{ action: `${base}/orders`, placeholder: t.panel.findShipment }}
    >
      <div className="space-y-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 px-5 py-5 text-white shadow-lift sm:px-6">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-brand-500/30 blur-3xl"
          />
          <div className="relative flex items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/20">
              <PinIcon className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[0.7rem] font-bold tracking-[0.14em] text-white/60 uppercase">
                {location.code} · {location.city}
              </p>
              <p
                className="font-display text-lg leading-tight font-extrabold sm:text-2xl"
                data-testid="store-location"
              >
                {location.name}
              </p>
            </div>
          </div>
        </div>
        {children}
      </div>
    </PanelShell>
  );
}
