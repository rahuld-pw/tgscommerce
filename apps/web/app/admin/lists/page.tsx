import Link from 'next/link';
import type { Route } from 'next';
import { adminTerms } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { CATALOG_TERM_KINDS, type CatalogTermKind } from '@gk/validators';
import { deleteTermAction, saveTermAction } from '@/app/admin/lists-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { SlugField } from '@/components/admin/slug-field';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

/** Boards, streams, subjects, mediums, publishers and class sections (D-123). */
export default async function CatalogListsPage({ searchParams }: PageProps<'/admin/lists'>) {
  const { ctx } = await pageAdmin();
  const terms = await adminTerms(ctx);
  const sp = await searchParams;
  const editing = terms.find((x) => x.id === sp.id);
  const kindParam = typeof sp.kind === 'string' ? sp.kind : undefined;
  const newKind: CatalogTermKind = CATALOG_TERM_KINDS.includes(kindParam as CatalogTermKind)
    ? (kindParam as CatalogTermKind)
    : 'board';
  const L = t.admin.listsPage;
  const K = t.catalog.termKinds;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{L.title}</h1>
        <p className="mt-1 text-sm text-ink-500">{L.hint}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid gap-4 md:grid-cols-2" data-testid="term-lists">
          {CATALOG_TERM_KINDS.map((kind) => {
            const rows = terms.filter((x) => x.kind === kind);
            return (
              <Card key={kind} className="min-w-0" data-testid={`list-${kind}`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <CardTitle>{K[kind]}</CardTitle>
                  <Link
                    href={`/admin/lists?kind=${kind}` as Route}
                    className="text-sm font-medium text-brand-700 hover:underline"
                  >
                    + {L.add}
                  </Link>
                </div>
                {rows.length === 0 ? (
                  <p className="text-sm text-ink-500">{L.empty}</p>
                ) : (
                  // A plain list, not a table: these cards are narrow and the panel's
                  // table styling (wide cell padding) made rows overflow the card.
                  <ul className="divide-y divide-ink-100 text-sm" aria-label={K[kind]}>
                    <li className="flex items-center gap-3 pb-2 text-xs font-bold tracking-[0.08em] text-ink-500 uppercase">
                      <span className="min-w-0 flex-1">{t.admin.name}</span>
                      <span>{L.products}</span>
                      <span className="w-12" aria-hidden="true" />
                    </li>
                    {rows.map((x) => (
                      <li key={x.id} className="flex items-center gap-3 py-2">
                        <span
                          className={`min-w-0 flex-1 truncate ${x.active ? '' : 'text-ink-500 line-through'}`}
                          title={x.name}
                        >
                          {x.name}
                        </span>
                        <span className="tabular-nums text-ink-700">{x.products}</span>
                        <Link
                          href={`/admin/lists?id=${x.id}` as Route}
                          className="w-12 text-right font-medium text-brand-700 hover:underline"
                          aria-label={`${t.admin.edit} ${x.name}`}
                        >
                          {t.admin.edit}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
        <div className="space-y-4 lg:sticky lg:top-6">
          <Card>
            <CardTitle className="mb-4">
              {editing ? `${t.admin.edit}: ${editing.name}` : format(L.addTo, { kind: K[newKind] })}
            </CardTitle>
            <AdminForm action={saveTermAction} key={editing?.id ?? `new-${newKind}`}>
              {editing && <input type="hidden" name="id" value={editing.id} />}
              {editing ? (
                <input type="hidden" name="kind" value={editing.kind} />
              ) : (
                <Select
                  name="kind"
                  label={L.tags}
                  defaultValue={newKind}
                  options={CATALOG_TERM_KINDS.map((k) => ({ value: k, label: K[k] }))}
                />
              )}
              <Field name="name" label={t.admin.name} defaultValue={editing?.name} required />
              <Grid>
                <SlugField defaultValue={editing?.slug} />
                <Field
                  name="sort"
                  label={t.admin.sortOrder}
                  defaultValue={editing?.sort ?? 0}
                  inputMode="numeric"
                />
              </Grid>
              {editing && (
                <Check name="active" label={t.admin.active} defaultChecked={editing.active} />
              )}
            </AdminForm>
          </Card>
          {editing && (
            <Card>
              <p className="mb-3 text-sm text-ink-500">
                {format(L.confirmRemove, { name: editing.name })}
              </p>
              <AdminForm
                action={deleteTermAction.bind(null, editing.id)}
                submitLabel={L.remove}
                variant="danger"
              >
                {null}
              </AdminForm>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
