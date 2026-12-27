import { dealProductOptions, getFunSettings, prizeStats } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { prizeLines } from '@gk/validators';
import { saveFunSettingsAction } from '@/app/admin/deals-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { db } from '@/server/db';

/** Deal of the day, scratch cards and spin-the-wheel (D-187). */
export default async function DealsPage() {
  const { ctx } = await pageAdmin();
  const A = t.discover.admin;
  const [s, products, stats] = await Promise.all([
    getFunSettings(db()),
    dealProductOptions(db()),
    prizeStats(ctx),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{A.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{A.hint}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <Card>
          <AdminForm action={saveFunSettingsAction} submitLabel={A.save}>
            <Select
              name="dealProductId"
              label={A.dealProduct}
              defaultValue={s.dealProductId ?? ''}
              options={[
                { value: '', label: A.dealAuto },
                ...products.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            <p className="-mt-2 text-xs text-ink-500">{A.dealHint}</p>
            <Check name="scratchEnabled" label={A.scratchOn} defaultChecked={s.scratchEnabled} />
            <Check name="spinEnabled" label={A.spinOn} defaultChecked={s.spinEnabled} />
            <div className="space-y-1.5">
              <label htmlFor="f-prizes" className="text-sm font-medium text-ink-900">
                {A.prizes}
              </label>
              <textarea
                id="f-prizes"
                name="prizes"
                rows={7}
                defaultValue={prizeLines(s.prizes)}
                className="w-full rounded-xl border border-ink-300 bg-white px-3.5 py-2.5 font-mono text-sm"
              />
              <p className="text-xs leading-snug text-ink-500">{A.prizesHint}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                name="minOrder"
                label={A.minOrder}
                type="number"
                defaultValue={s.minOrderPaise / 100}
              />
              <Field
                name="validDays"
                label={A.validDays}
                type="number"
                defaultValue={s.validDays}
              />
              <Field
                name="percentCap"
                label={t.discover.admin.percentCap}
                type="number"
                defaultValue={s.percentCapPaise / 100}
              />
            </div>
          </AdminForm>
        </Card>
        <Card>
          <CardTitle>{A.plays}</CardTitle>
          {stats.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">—</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {stats.map((r) => (
                <li key={`${r.kind}-${r.label}`} className="flex justify-between gap-3">
                  <span>
                    {r.kind === 'spin' ? '🎡' : '🎟️'} {r.label}
                  </span>
                  <span className="tabular-nums text-ink-700">
                    {r.plays} · {r.used} {A.redeemed}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
