import Link from 'next/link';
import type { Route } from 'next';
import { agentDrops, windowLabel } from '@gk/core';
import { Badge } from '@gk/ui';
import { ContactButtons } from '@/components/agent/contact-buttons';
import { BoxIcon, ChevronRightIcon, PinIcon, TruckIcon, WalletIcon } from '@/components/icons';
import { formatInr } from '@/lib/catalog-format';
import { shipmentTone } from '@/lib/fulfilment-format';
import { format, t } from '@/lib/i18n';
import { requirePanel } from '@/server/auth';
import { db } from '@/server/db';

/** Drops already finished today: listed small, below the ones still to do. */
const FINISHED = new Set(['delivered', 'rejected_at_door']);

const itemsText = (n: number) =>
  n === 1 ? t.agent.itemCount.one : format(t.agent.itemCount.other, { n });

const dayIst = (date: string) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

export default async function AgentHome() {
  const user = await requirePanel('agent', '/agent');
  const drops = await agentDrops(db(), user);
  const done = drops.filter((d) => FINISHED.has(d.status));
  const live = drops.filter((d) => !FINISHED.has(d.status));
  const out = drops.filter((d) => d.status === 'out_for_delivery').length;
  // Open drops by booked delivery window (D-165); agentDrops already sorts them.
  const groups: { key: string; label: string; drops: typeof live }[] = [];
  for (const d of live) {
    const w = windowLabel(d.deliverySlotStart, d.deliverySlotEnd);
    const key = w ? `${w.date} ${w.time}` : 'none';
    const label = w ? `${dayIst(w.date)} · ${w.time}` : t.deliverySlots.noWindow;
    const g = groups.find((x) => x.key === key);
    if (g) g.drops.push(d);
    else groups.push({ key, label, drops: [d] });
  }
  const cash = drops.reduce((sum, d) => sum + d.collectPaise, 0);
  const tiles = [
    {
      icon: BoxIcon,
      label: t.agent.stats.drops,
      value: String(live.length),
      tone: 'from-brand-500 to-brand-700',
    },
    {
      icon: TruckIcon,
      label: t.agent.stats.out,
      value: String(out),
      tone: 'from-accent-500 to-accent-700',
    },
    {
      icon: WalletIcon,
      label: t.agent.stats.cash,
      value: formatInr(cash),
      tone: 'from-emerald-500 to-emerald-700',
    },
  ];
  return (
    <div className="space-y-5">
      <h1>{t.agent.dashboard}</h1>
      <ul className="grid grid-cols-3 gap-2 sm:gap-3">
        {tiles.map(({ icon: Icon, label, value, tone }) => (
          <li
            key={label}
            className={`rounded-2xl bg-gradient-to-br ${tone} p-3 text-white shadow-card sm:p-4`}
          >
            <Icon className="size-5 opacity-80" />
            <p className="mt-2 font-display text-xl font-extrabold tabular-nums sm:text-2xl">
              {value}
            </p>
            <p className="text-[0.7rem] leading-tight font-medium text-white/80 sm:text-xs">
              {label}
            </p>
          </li>
        ))}
      </ul>

      {!live.length && (
        <div className="rounded-3xl border border-dashed border-ink-300 bg-white px-6 py-12 text-center">
          <TruckIcon className="mx-auto size-10 text-ink-300" />
          <p className="mt-3 text-sm text-ink-700">{t.agent.none}</p>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.key} className="space-y-2" data-testid="agent-window">
          <h2 className="text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
            {g.label} · {g.drops.length}
          </h2>
          <ul className="space-y-3">
            {g.drops.map((d) => (
              <li
                key={d.id}
                className="overflow-hidden rounded-3xl border border-ink-300/60 bg-white shadow-card"
                data-testid="agent-drop"
              >
                <Link
                  href={`/agent/${d.id}` as Route}
                  className="group flex items-start gap-3 p-4 hover:bg-brand-50/40"
                >
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white">
                    <BoxIcon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-extrabold text-ink-900">
                        {format(t.agent.drop, { no: d.shipmentNo })}
                      </span>
                      <Badge tone={shipmentTone(d.status)}>
                        {t.orders.shipmentStatus[d.status]}
                      </Badge>
                    </span>
                    <span className="mt-1 block text-sm font-medium text-ink-900">
                      {d.customerName} · {itemsText(d.itemCount)}
                    </span>
                    <span className="mt-1 flex items-start gap-1.5 text-sm text-ink-700">
                      <PinIcon className="mt-0.5 size-4 shrink-0 text-ink-500" />
                      {d.addressText}
                    </span>
                  </span>
                  <ChevronRightIcon className="mt-3 size-5 shrink-0 text-ink-300 group-hover:text-brand-600" />
                </Link>
                <div className="space-y-3 border-t border-ink-100 bg-canvas/60 px-4 py-3">
                  {d.collectPaise > 0 && (
                    <p className="flex items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 text-sm font-semibold text-warning">
                      <WalletIcon className="size-4" />
                      {format(t.agent.collect, { amount: formatInr(d.collectPaise) })}
                    </p>
                  )}
                  <ContactButtons phone={d.customerPhone} mapUrl={d.mapUrl} pinned={d.pinned} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {done.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
            {t.agent.doneToday} · {done.length}
          </h2>
          <ul className="divide-y divide-ink-100 overflow-hidden rounded-2xl bg-white ring-1 ring-ink-300/60">
            {done.map((d) => (
              <li key={d.id} data-testid="agent-drop">
                <Link
                  href={`/agent/${d.id}` as Route}
                  className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-canvas"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink-900">
                      {format(t.agent.drop, { no: d.shipmentNo })}
                    </span>
                    <span className="block truncate text-ink-500">
                      {d.customerName} · {itemsText(d.itemCount)}
                    </span>
                  </span>
                  <Badge tone={shipmentTone(d.status)}>{t.orders.shipmentStatus[d.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
