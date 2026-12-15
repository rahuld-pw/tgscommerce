import Link from 'next/link';
import type { Route } from 'next';
import { countCategories, listCounts } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { startCountAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, Select } from '@/components/admin/fields';
import { StatusBadge } from '@/components/inventory/status-badge';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageStore } from '@/server/admin-page';

export default async function CountsPage({ params }: PageProps<'/store/[loc]/counts'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const [counts, cats] = await Promise.all([listCounts(ctx, loc), countCategories(ctx.db)]);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t.inventory.counts}</h1>
      <Card>
        <CardTitle>{t.inventory.startCount}</CardTitle>
        <AdminForm
          action={startCountAction}
          submitLabel={t.inventory.startCount}
          className="mt-3 space-y-4"
        >
          <input type="hidden" name="locationId" value={loc} />
          <Grid>
            <Select
              name="categoryId"
              label={t.inventory.countScope}
              options={[
                { value: '', label: t.inventory.allItems },
                ...cats.map((c) => ({
                  value: c.id,
                  label: `${'— '.repeat(c.path.split('/').length - 1)}${c.name}`,
                })),
              ]}
            />
            <Field name="note" label={t.inventory.notes} />
          </Grid>
        </AdminForm>
      </Card>
      {!counts.length ? (
        <p className="text-sm text-ink-500">{t.inventory.noRows}</p>
      ) : (
        <table className="w-full text-sm" data-testid="counts-table">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1 pr-3">{t.inventory.when}</th>
              <th className="pr-3">{t.inventory.countScope}</th>
              <th className="pr-3">{t.admin.status}</th>
              <th className="pr-3 text-right">{t.inventory.counted}</th>
              <th className="pr-3 text-right">{t.inventory.variance}</th>
              <th>{t.inventory.by}</th>
            </tr>
          </thead>
          <tbody>
            {counts.map((c) => (
              <tr key={c.id} className="border-t border-ink-100">
                <td className="py-1 pr-3">
                  <Link
                    href={`/store/${loc}/counts/${c.id}` as Route}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {dateTime(c.createdAt)}
                  </Link>
                </td>
                <td className="pr-3">{c.scopeNote?.split('\n')[0]}</td>
                <td className="pr-3">
                  <StatusBadge status={c.status} />
                </td>
                <td className="pr-3 text-right tabular-nums">
                  {c.counted} / {c.items}
                </td>
                <td className="pr-3 text-right tabular-nums">{c.variances}</td>
                <td className="text-ink-500">{c.countedByName ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
