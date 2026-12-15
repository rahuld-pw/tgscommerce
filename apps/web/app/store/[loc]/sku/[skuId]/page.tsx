import { canAtLocation, skuStockDetail } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { adjustAction, reorderAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, rupees, Select } from '@/components/admin/fields';
import { MovementsTable } from '@/components/inventory/movements-table';
import { t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

export default async function SkuStockPage({ params }: PageProps<'/store/[loc]/sku/[skuId]'>) {
  const { loc, skuId } = await params;
  const { ctx } = await pageStore();
  const { level, movements } = await orNotFound(skuStockDetail(ctx, loc, skuId));
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  const hidden = (
    <>
      <input type="hidden" name="locationId" value={loc} />
      <input type="hidden" name="skuId" value={skuId} />
    </>
  );
  const stats: [string, number | string][] = [
    [t.inventory.onHand, level.onHand],
    [t.inventory.reserved, level.reserved],
    [t.inventory.available, level.available],
    [t.inventory.inTransit, level.inTransitIn],
    [t.inventory.reorderLevel, level.reorderLevel],
  ];
  if (level.avgCostPaise != null)
    stats.push([t.inventory.avgCost, `₹${rupees(level.avgCostPaise)}`]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">
        {level.skuCode} · {level.productName}
        {level.title && level.title !== level.productName ? ` – ${level.title}` : ''}
      </h1>
      <dl
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
        data-testid="level-stats"
      >
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-ink-300 bg-white p-3">
            <dt className="text-xs text-ink-500">{k}</dt>
            <dd className="text-xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {manager ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardTitle>{t.inventory.adjust}</CardTitle>
            <AdminForm action={adjustAction} className="mt-3 space-y-4" resetOnSuccess>
              {hidden}
              <Grid>
                <Select
                  name="kind"
                  label={t.inventory.kind}
                  options={[
                    { value: 'adjustment', label: t.inventory.correction },
                    { value: 'damage', label: t.inventory.damage },
                  ]}
                />
                <Field
                  name="delta"
                  label={t.inventory.delta}
                  hint={t.inventory.adjustHint}
                  inputMode="numeric"
                  required
                />
              </Grid>
              <Field name="reason" label={t.inventory.reason} required />
            </AdminForm>
          </Card>
          <Card>
            <CardTitle>{t.inventory.reorderLevel}</CardTitle>
            <AdminForm
              action={reorderAction}
              className="mt-3 space-y-4"
              submitLabel={t.inventory.saveReorder}
            >
              {hidden}
              <Field
                name="reorderLevel"
                label={t.inventory.reorderLevel}
                type="number"
                defaultValue={level.reorderLevel}
              />
            </AdminForm>
          </Card>
        </div>
      ) : (
        <p className="text-sm text-ink-500">{t.inventory.managerOnly}</p>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t.inventory.movements}</h2>
        <MovementsTable rows={movements} showSku={false} />
      </section>
    </div>
  );
}
