import Link from 'next/link';
import type { Route } from 'next';
import { adminCategories } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { saveCategory } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { LayersIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

type Policy = keyof typeof t.admin.categoryList.policies;
const policyLabel = (p: string) => t.admin.categoryList.policies[p as Policy] ?? p;

export default async function CategoriesPage({ searchParams }: PageProps<'/admin/categories'>) {
  const { ctx } = await pageAdmin();
  const cats = await adminCategories(ctx);
  const editId = (await searchParams).id;
  const editing = cats.find((c) => c.id === editId);
  const L = t.admin.categoryList;
  const parentOptions = [
    { value: '', label: t.admin.none },
    ...cats.filter((c) => c.id !== editing?.id).map((c) => ({ value: c.id, label: c.path })),
  ];
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1>{t.admin.categories}</h1>
          <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-sm font-semibold text-ink-700 tabular-nums">
            {cats.length}
          </span>
        </div>
        <p className="text-sm text-ink-500">{L.hint}</p>
        {cats.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-ink-300 bg-white p-10 text-center text-sm text-ink-500">
            {L.empty}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="category-table">
              <thead>
                <tr>
                  <th>{t.admin.name}</th>
                  <th className="hidden text-right sm:table-cell">{L.products}</th>
                  <th className="hidden md:table-cell">{L.returns}</th>
                  <th>{L.status}</th>
                  <th className="hidden sm:table-cell">
                    <span className="sr-only">{t.admin.edit}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {cats.map((c) => {
                  const depth = c.path.split('/').length - 1;
                  return (
                    <tr
                      key={c.id}
                      data-selected={c.id === editing?.id || undefined}
                      className="data-[selected]:bg-brand-50/70"
                    >
                      <td>
                        <div
                          className="flex min-w-0 items-center gap-3"
                          style={{ paddingLeft: `${depth * 1.75}rem` }}
                        >
                          {depth === 0 ? (
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-accent-50 text-brand-700">
                              <LayersIcon className="size-4" aria-hidden="true" />
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="ml-1 h-5 w-3 shrink-0 rounded-bl-md border-b-2 border-l-2 border-ink-300/80"
                            />
                          )}
                          <span className="min-w-0">
                            <Link
                              href={`/admin/categories?id=${c.id}` as Route}
                              className={depth === 0 ? '' : 'font-medium!'}
                            >
                              {c.name}
                            </Link>
                            <span className="block truncate text-xs text-ink-500">
                              /{c.path}
                              <span className="sm:hidden">
                                {' '}
                                · {c.productCount} {L.products.toLowerCase()}
                              </span>
                            </span>
                          </span>
                        </div>
                      </td>
                      <td className="hidden text-right tabular-nums sm:table-cell">
                        {c.productCount}
                      </td>
                      <td className="hidden md:table-cell">
                        <span className="block whitespace-nowrap">
                          {c.returnPolicy === 'none'
                            ? policyLabel('none')
                            : format(L.days, { n: c.returnWindowDays })}
                        </span>
                        {c.returnPolicy !== 'none' && (
                          <span className="block text-xs text-ink-500">
                            {policyLabel(c.returnPolicy)}
                          </span>
                        )}
                      </td>
                      <td>
                        <Badge tone={c.active ? 'success' : 'neutral'}>
                          {c.active ? L.shown : L.hidden}
                        </Badge>
                      </td>
                      <td className="hidden text-right sm:table-cell">
                        <Link href={`/admin/categories?id=${c.id}` as Route}>{t.admin.edit}</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Card className="xl:sticky xl:top-24">
        <CardTitle className="mb-4">
          {editing ? format(L.editTitle, { name: editing.name }) : L.newTitle}
        </CardTitle>
        <AdminForm action={saveCategory} key={editing?.id ?? 'new'}>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <Field name="name" label={t.admin.name} defaultValue={editing?.name} required />
          <Field
            name="slug"
            label={t.admin.slug}
            defaultValue={editing?.slug}
            required
            hint={L.slugHint}
          />
          <Select
            name="parentId"
            label={t.admin.parent}
            defaultValue={editing?.parentId}
            options={parentOptions}
          />
          <Grid>
            <Field
              name="sort"
              label={t.admin.sortOrder}
              type="number"
              defaultValue={editing?.sort ?? 0}
            />
            <Field
              name="returnWindowDays"
              label={L.returnWindow}
              type="number"
              defaultValue={editing?.returnWindowDays ?? 7}
            />
          </Grid>
          <Select
            name="returnPolicy"
            label={L.returnPolicy}
            defaultValue={editing?.returnPolicy ?? 'damaged_or_wrong'}
            options={(Object.keys(L.policies) as Policy[]).map((p) => ({
              value: p,
              label: L.policies[p],
            }))}
          />
          <Check name="active" label={t.admin.active} defaultChecked={editing?.active ?? true} />
        </AdminForm>
        {editing && (
          <Link
            href="/admin/categories"
            className="mt-3 inline-block text-sm text-ink-500 hover:underline"
          >
            {L.backToNew}
          </Link>
        )}
      </Card>
    </div>
  );
}
