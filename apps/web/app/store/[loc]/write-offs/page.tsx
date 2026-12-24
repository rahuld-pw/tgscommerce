import { canAtLocation, listWriteOffs, oldEditionStock } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { WRITE_OFF_REASONS } from '@gk/validators';
import { decideWriteOffAction, requestWriteOffAction } from '@/app/actions/trade';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, Select } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageStore } from '@/server/admin-page';

const W = t.writeOffs;
const TONE = { pending: 'warning', approved: 'success', rejected: 'neutral' } as const;

/** Write damaged, lost or old-edition stock off the books (D-179). */
export default async function StoreWriteOffsPage({ params }: PageProps<'/store/[loc]/write-offs'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  const [rows, old] = await Promise.all([listWriteOffs(ctx, loc), oldEditionStock(ctx, loc)]);
  const pending = rows.filter((r) => r.status === 'pending');
  const done = rows.filter((r) => r.status !== 'pending');
  const reasons = WRITE_OFF_REASONS.map((r) => ({ value: r, label: W.reasons[r] }));
  return (
    <div className="space-y-6" data-testid="store-write-offs">
      <div>
        <h1 className="text-2xl font-semibold">{W.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{W.intro}</p>
      </div>
      <Card>
        <CardTitle className="mb-4">{W.request}</CardTitle>
        <AdminForm
          action={requestWriteOffAction.bind(null, loc)}
          submitLabel={manager ? W.submitManager : W.submit}
          resetOnSuccess
        >
          <Grid>
            <Field name="sku" label={W.sku} hint={W.skuHint} required />
            <Field name="quantity" type="number" label={W.quantity} defaultValue={1} required />
            <Select name="reason" label={W.reason} options={reasons} defaultValue="damaged" />
            <Field name="note" label={W.note} />
          </Grid>
        </AdminForm>
      </Card>

      <Card>
        <CardTitle className="mb-3">{W.pending}</CardTitle>
        {!pending.length && <p className="text-sm text-ink-500">{W.pendingNone}</p>}
        <ul className="divide-y divide-ink-100">
          {pending.map((r) => (
            <li key={r.id} className="space-y-2 py-3" data-testid="write-off-pending">
              <p className="text-sm">
                <span className="font-medium">{r.title}</span> ({r.skuCode}) · {r.quantity} ·{' '}
                {W.reasons[r.reason]}
                {r.valuePaise != null && ` · ${formatInr(r.valuePaise)}`}
              </p>
              <p className="text-xs text-ink-500">
                {r.requestedByName ?? '—'} · {dateTime(r.createdAt)}
                {r.note && ` · ${r.note}`}
              </p>
              {manager && (
                <div className="flex flex-wrap gap-2">
                  <AdminForm
                    action={decideWriteOffAction.bind(null, loc, r.id, true)}
                    submitLabel={W.approve}
                    className="flex items-end gap-2"
                  />
                  <AdminForm
                    action={decideWriteOffAction.bind(null, loc, r.id, false)}
                    submitLabel={W.reject}
                    variant="secondary"
                    className="flex items-end gap-2"
                  >
                    <Field id={`dn-${r.id}`} name="decisionNote" label={W.decisionNote} />
                  </AdminForm>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardTitle className="mb-2">{W.oldEditions}</CardTitle>
        <p className="mb-3 text-sm text-ink-500">{W.oldEditionsIntro}</p>
        {!old.length ? (
          <p className="text-sm text-ink-500">{W.oldEditionsNone}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{W.item}</th>
                  <th>{W.wasOn}</th>
                  <th>{W.newYear}</th>
                  <th className="text-right">{W.onHand}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {old.map((o) => (
                  <tr key={o.skuId} className="border-t border-ink-100" data-testid="old-edition">
                    <td className="py-2">
                      <span className="font-medium">{o.title}</span>
                      <span className="block text-xs text-ink-500">
                        {o.skuCode}
                        {o.edition && ` · ${o.edition}`}
                      </span>
                    </td>
                    <td className="text-xs">{o.oldLists.join('; ')}</td>
                    <td className="text-xs">{o.newYear}</td>
                    <td className="text-right">{o.onHand}</td>
                    <td className="text-right">
                      {o.available > 0 && (
                        <AdminForm
                          action={requestWriteOffAction.bind(null, loc)}
                          submitLabel={format(W.writeOffAll, { n: o.available })}
                          variant="secondary"
                          className="inline-flex"
                        >
                          <input type="hidden" name="skuId" value={o.skuId} />
                          <input type="hidden" name="quantity" value={o.available} />
                          <input type="hidden" name="reason" value="obsolete" />
                        </AdminForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle className="mb-3">{W.recent}</CardTitle>
        {!done.length ? (
          <p className="text-sm text-ink-500">{W.recentNone}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{W.item}</th>
                  <th className="text-right">{W.quantity}</th>
                  <th>{W.reason}</th>
                  <th>{W.status}</th>
                  <th className="text-right">{W.value}</th>
                  <th>{W.decidedBy}</th>
                  <th>{W.when}</th>
                </tr>
              </thead>
              <tbody>
                {done.map((r) => (
                  <tr key={r.id} className="border-t border-ink-100" data-testid="write-off-row">
                    <td className="py-2">
                      {r.title}
                      <span className="block text-xs text-ink-500">{r.skuCode}</span>
                    </td>
                    <td className="text-right">{r.quantity}</td>
                    <td>{W.reasons[r.reason]}</td>
                    <td>
                      <Badge tone={TONE[r.status]}>{W.statuses[r.status]}</Badge>
                    </td>
                    <td className="text-right">
                      {r.valuePaise != null ? formatInr(r.valuePaise) : '—'}
                    </td>
                    <td>{r.decidedByName ?? '—'}</td>
                    <td>{r.decidedAt ? dateTime(r.decidedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
