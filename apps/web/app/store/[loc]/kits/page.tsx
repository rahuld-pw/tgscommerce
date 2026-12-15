import { kitBuildOptions } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { assembleAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function KitsPage({ params }: PageProps<'/store/[loc]/kits'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const kits = await kitBuildOptions(ctx, loc);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.inventory.kits}</h1>
      {!kits.length && <p className="text-sm text-ink-500">{t.inventory.noRows}</p>}
      {kits.map((k) => (
        <Card key={k.kitSkuId} data-testid="kit-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <CardTitle>
              {k.skuCode} · {k.name}
            </CardTitle>
            <p className="text-sm">
              {t.inventory.onHand}: <strong data-testid="kit-on-hand">{k.onHand}</strong> ·{' '}
              {t.inventory.buildable}: <strong>{k.buildable}</strong>
            </p>
          </div>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-ink-700">{t.inventory.components}</summary>
            <ul className="mt-1 space-y-0.5">
              {k.components.map((c) => (
                <li key={c.skuCode}>
                  {c.qty} × {c.skuCode} {c.title} — {t.inventory.available.toLowerCase()}{' '}
                  {c.available}
                </li>
              ))}
            </ul>
          </details>
          <AdminForm
            action={assembleAction}
            submitLabel={t.inventory.build}
            className="mt-3 flex flex-wrap items-end gap-3"
          >
            <input type="hidden" name="locationId" value={loc} />
            <input type="hidden" name="kitSkuId" value={k.kitSkuId} />
            <Field
              id={`qty-${k.kitSkuId}`}
              name="quantity"
              label={t.inventory.kitQty}
              type="number"
              defaultValue={1}
            />
          </AdminForm>
        </Card>
      ))}
    </div>
  );
}
