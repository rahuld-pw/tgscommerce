import Link from 'next/link';
import type { Route } from 'next';
import { inventorySummary } from '@gk/core';
import { Badge } from '@gk/ui';
import { ArrowRightIcon, StoreIcon, WarehouseIcon } from '@/components/icons';
import { PanelShell } from '@/components/panel-shell';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

/** Pick a store or warehouse; each card shows its stock at a glance. */
export default async function StoreOverview() {
  const { ctx } = await pageStore();
  const rows = await inventorySummary(ctx);
  return (
    <PanelShell
      title={t.panel.store}
      groups={[
        {
          label: t.panel.groups.locations,
          links: rows.map((r) => ({
            href: `/store/${r.locationId}`,
            label: r.name,
            icon: r.type === 'central_warehouse' ? ('warehouse' as const) : ('store' as const),
          })),
        },
      ]}
    >
      <div className="space-y-5">
        <div>
          <h1>{t.store.chooseLocation}</h1>
          <p className="mt-1 text-sm text-ink-500">{t.panel.chooseLocationHint}</p>
        </div>
        {!rows.length && <p className="text-sm text-ink-500">{t.store.noLocations}</p>}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const Icon = r.type === 'central_warehouse' ? WarehouseIcon : StoreIcon;
            return (
              <Link
                key={r.locationId}
                href={`/store/${r.locationId}` as Route}
                data-testid="store-card"
                className="group flex h-full flex-col rounded-3xl border border-ink-300/60 bg-white p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lift"
              >
                <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-sm">
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.7rem] font-bold tracking-[0.12em] text-ink-500 uppercase">
                      {r.code}
                    </p>
                    <p className="font-display text-lg leading-snug font-extrabold text-ink-900">
                      {r.name}
                    </p>
                  </div>
                  <ArrowRightIcon className="mt-1 size-4 text-ink-300 transition-colors group-hover:text-brand-600" />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-ink-100/70 px-3 py-2">
                    <dt className="text-xs text-ink-500">{t.inventory.skus}</dt>
                    <dd className="font-display text-xl font-extrabold tabular-nums">{r.skus}</dd>
                  </div>
                  <div className="rounded-2xl bg-ink-100/70 px-3 py-2">
                    <dt className="text-xs text-ink-500">{t.inventory.units}</dt>
                    <dd className="font-display text-xl font-extrabold tabular-nums">{r.units}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.inTransitIn > 0 && (
                    <Badge tone="info">
                      {t.inventory.inTransit}: {r.inTransitIn}
                    </Badge>
                  )}
                  {r.lowStock > 0 && (
                    <Badge tone="warning">
                      {t.inventory.lowStock}: {r.lowStock}
                    </Badge>
                  )}
                  {r.pendingTransfers > 0 && (
                    <Badge tone="info">
                      {t.inventory.openTransfers}: {r.pendingTransfers}
                    </Badge>
                  )}
                  {r.openCounts > 0 && (
                    <Badge>
                      {t.inventory.openCounts}: {r.openCounts}
                    </Badge>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </PanelShell>
  );
}
