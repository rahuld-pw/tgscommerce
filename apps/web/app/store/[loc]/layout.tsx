import Link from 'next/link';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { DomainError, inventoryLocation } from '@gk/core';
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
  const tabs = [
    { href: `${base}/orders`, label: t.fulfilment.orders },
    { href: `${base}/pickup`, label: t.fulfilment.pickupDesk },
    { href: `${base}/returns`, label: t.fulfilment.returns },
    { href: base, label: t.inventory.stock },
    { href: `${base}/reorder`, label: t.inventory.reorder },
    { href: `${base}/transfers`, label: t.inventory.transfers },
    { href: `${base}/counts`, label: t.inventory.counts },
    { href: `${base}/receive`, label: t.inventory.receive },
    { href: `${base}/kits`, label: t.inventory.kits },
    { href: `${base}/movements`, label: t.inventory.movements },
  ];
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
          {location.code} · {location.city}
        </p>
        <p className="text-lg font-semibold" data-testid="store-location">
          {location.name}
        </p>
      </div>
      <nav aria-label={t.inventory.title} className="flex flex-wrap gap-1 border-b border-ink-300">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href as Route}
            className="rounded-t px-3 py-1.5 text-sm text-ink-700 hover:bg-ink-100"
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
