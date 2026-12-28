import { notFound } from 'next/navigation';
import { can, RESET_GROUPS, RESET_PHRASE, resetPreview } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { resetShopAction } from '@/app/admin/reset-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export const metadata = { robots: { index: false } };

const R = t.reset;

/** Start fresh: empty orders, stock, catalogue, stores and customers (super admins, D-197). */
export default async function ResetPage() {
  const { ctx } = await pageAdmin();
  if (!can(ctx.actor, 'shop.reset')) notFound();
  const counts = await resetPreview(ctx);
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{R.title}</h1>
        <p className="mt-1 text-sm text-ink-500">{R.intro}</p>
      </div>
      <Card className="ring-2 ring-danger/40">
        <CardTitle className="mb-3 text-danger">{R.danger}</CardTitle>
        <AdminForm action={resetShopAction} variant="danger" submitLabel={R.submit} resetOnSuccess>
          <fieldset className="space-y-3" data-testid="reset-groups">
            <legend className="mb-1 text-sm font-medium">{R.what}</legend>
            {RESET_GROUPS.map((g) => (
              <label
                key={g}
                className="flex items-start gap-3 rounded-xl px-3 py-2 ring-1 ring-ink-200"
              >
                <input
                  type="checkbox"
                  name="groups"
                  value={g}
                  className="mt-1 size-4 accent-red-600"
                />
                <span>
                  <span className="block font-medium">
                    {R.groups[g].title}{' '}
                    <span className="text-xs font-normal text-ink-500 tabular-nums">
                      {format(R.rows, { n: counts[g] })}
                    </span>
                  </span>
                  <span className="block text-sm text-ink-500">{R.groups[g].hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-sm text-ink-700">{R.keeps}</p>
          <Field
            name="confirm"
            label={format(R.confirmLabel, { phrase: RESET_PHRASE })}
            required
          />
        </AdminForm>
      </Card>
    </div>
  );
}
