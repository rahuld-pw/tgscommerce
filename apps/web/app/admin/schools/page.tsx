import Link from 'next/link';
import type { Route } from 'next';
import { adminLocations, adminSchools } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { saveSchool } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { SlugField } from '@/components/admin/slug-field';

export default async function SchoolsAdminPage({ searchParams }: PageProps<'/admin/schools'>) {
  const { ctx } = await pageAdmin();
  const [schools, locations] = await Promise.all([adminSchools(ctx), adminLocations(ctx)]);
  const editId = (await searchParams).id;
  const editing = schools.find((s) => s.id === editId);
  const stores = [
    { value: '', label: t.admin.none },
    ...locations
      .filter((l) => l.type === 'school_store')
      .map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` })),
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <section>
        <h1 className="mb-4 text-2xl font-semibold">{t.admin.schools}</h1>
        <table className="w-full text-sm">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1">{t.admin.name}</th>
              <th>City</th>
              <th>Board</th>
              <th>Store</th>
              <th>{t.admin.active}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schools.map((s) => (
              <tr key={s.id} className="border-t border-ink-100">
                <td className="py-1">{s.name}</td>
                <td>{s.city}</td>
                <td>{s.board}</td>
                <td>{locations.find((l) => l.id === s.locationId)?.code ?? '—'}</td>
                <td>{s.active ? '✓' : '—'}</td>
                <td>
                  <Link
                    href={`/admin/schools?id=${s.id}` as Route}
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
          {editing ? `${t.admin.edit}: ${editing.name}` : `${t.admin.new} school`}
        </CardTitle>
        <AdminForm action={saveSchool} key={editing?.id ?? 'new'}>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <Field name="name" label={t.admin.name} defaultValue={editing?.name} required />
          <SlugField defaultValue={editing?.slug} />
          <Grid>
            <Field name="city" label="City" defaultValue={editing?.city} required />
            <Field name="board" label="Board" defaultValue={editing?.board} placeholder="CBSE" />
            <Field
              name="partnerSharePct"
              label={t.growth.partner.shareLabel}
              defaultValue={editing ? editing.partnerShareBp / 100 : 0}
              inputMode="decimal"
              hint={t.growth.partner.shareHint}
            />
          </Grid>
          <Select
            name="locationId"
            label="School store"
            defaultValue={editing?.locationId}
            options={stores}
          />
          <Check
            name="requiresVerification"
            label="Requires enrolment verification"
            defaultChecked={editing?.requiresVerification}
          />
          <Check name="active" label={t.admin.active} defaultChecked={editing?.active ?? true} />
        </AdminForm>
      </Card>
    </div>
  );
}
