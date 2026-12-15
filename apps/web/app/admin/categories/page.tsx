import Link from 'next/link';
import type { Route } from 'next';
import { adminCategories } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { saveCategory } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function CategoriesPage({ searchParams }: PageProps<'/admin/categories'>) {
  const { ctx } = await pageAdmin();
  const cats = await adminCategories(ctx);
  const editId = (await searchParams).id;
  const editing = cats.find((c) => c.id === editId);
  const parentOptions = [
    { value: '', label: t.admin.none },
    ...cats.filter((c) => c.id !== editing?.id).map((c) => ({ value: c.id, label: c.path })),
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <section>
        <h1 className="mb-4 text-2xl font-semibold">{t.admin.categories}</h1>
        <table className="w-full text-sm">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1">{t.admin.name}</th>
              <th>Path</th>
              <th>Returns</th>
              <th>{t.admin.active}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c.id} className="border-t border-ink-100">
                <td
                  className="py-1"
                  style={{ paddingLeft: `${(c.path.split('/').length - 1) * 1.25}rem` }}
                >
                  {c.name}
                </td>
                <td className="text-ink-500">{c.path}</td>
                <td>
                  {c.returnWindowDays}d · {c.returnPolicy}
                </td>
                <td>{c.active ? '✓' : '—'}</td>
                <td>
                  <Link
                    href={`/admin/categories?id=${c.id}` as Route}
                    className="text-brand-700 hover:underline"
                  >
                    {t.admin.edit}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <Card>
        <CardTitle className="mb-4">
          {editing ? `${t.admin.edit}: ${editing.name}` : `${t.admin.new} category`}
        </CardTitle>
        <AdminForm action={saveCategory} key={editing?.id ?? 'new'}>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <Field name="name" label={t.admin.name} defaultValue={editing?.name} required />
          <Field
            name="slug"
            label={t.admin.slug}
            defaultValue={editing?.slug}
            required
            hint="lowercase-with-hyphens"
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
              label="Return window (days)"
              type="number"
              defaultValue={editing?.returnWindowDays ?? 7}
            />
          </Grid>
          <Select
            name="returnPolicy"
            label="Return policy"
            defaultValue={editing?.returnPolicy ?? 'damaged_or_wrong'}
            options={[
              { value: 'damaged_or_wrong', label: 'Damaged or wrong item only' },
              { value: 'unused_with_tags', label: 'Unused, with tags (size exchange)' },
              { value: 'none', label: 'No returns' },
            ]}
          />
          <Check name="active" label={t.admin.active} defaultChecked={editing?.active ?? true} />
        </AdminForm>
        {editing && (
          <Link
            href="/admin/categories"
            className="mt-3 inline-block text-sm text-ink-500 hover:underline"
          >
            {t.admin.new} category
          </Link>
        )}
      </Card>
    </div>
  );
}
