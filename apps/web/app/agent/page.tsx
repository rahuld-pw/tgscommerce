import Link from 'next/link';
import type { Route } from 'next';
import { agentDrops } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { shipmentTone, telHref } from '@/lib/fulfilment-format';
import { format, t } from '@/lib/i18n';
import { requirePanel } from '@/server/auth';
import { db } from '@/server/db';

export default async function AgentHome() {
  const user = await requirePanel('agent', '/agent');
  const drops = await agentDrops(db(), user);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">{t.agent.dashboard}</h1>
      {!drops.length && (
        <Card>
          <p className="text-sm text-ink-700">{t.agent.none}</p>
        </Card>
      )}
      {drops.map((d) => (
        <Card key={d.id} className="space-y-2" data-testid="agent-drop">
          <div className="flex items-baseline justify-between gap-2">
            <CardTitle>
              <Link href={`/agent/${d.id}` as Route} className="text-brand-700 hover:underline">
                {format(t.agent.drop, { no: d.shipmentNo })}
              </Link>
            </CardTitle>
            <Badge tone={shipmentTone(d.status)}>{t.orders.shipmentStatus[d.status]}</Badge>
          </div>
          <p className="text-sm">
            {d.customerName} · {d.itemCount} {t.fulfilment.items.toLowerCase()}
          </p>
          <p className="text-sm text-ink-700">{d.addressText}</p>
          {d.collectPaise > 0 && (
            <p className="text-sm font-medium text-warning">
              {format(t.agent.collect, { amount: formatInr(d.collectPaise) })}
            </p>
          )}
          <div className="flex gap-4 text-sm">
            {d.customerPhone && (
              <a href={telHref(d.customerPhone)} className="text-brand-700 underline">
                {t.agent.call}
              </a>
            )}
            {d.mapUrl && (
              <a
                href={d.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="text-brand-700 underline"
              >
                {t.agent.navigate}
              </a>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
