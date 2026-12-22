import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import {
  adminBooklists,
  adminSchools,
  booklistDetail,
  booklistItemsForEdit,
  preorderDemand,
} from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import {
  deleteBooklistAction,
  importBooklistAction,
  releasePreordersAction,
  saveBooklistAction,
} from '@/app/admin/growth-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { BooklistFields } from '@/components/admin/booklist-form';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const B = t.growth.booklists;

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export default async function BooklistEditPage({ params }: PageProps<'/admin/booklists/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const [lists, schools] = await Promise.all([adminBooklists(ctx), adminSchools(ctx)]);
  const b = lists.find((x) => x.id === id);
  if (!b) notFound();
  const [items, demand, detail] = await Promise.all([
    booklistItemsForEdit(ctx, id),
    preorderDemand(ctx, id),
    booklistDetail(ctx.db, id, { includeDrafts: true }),
  ]);
  const csv = [
    'sku_code,quantity,optional,note',
    ...items.map((i) =>
      [i.sku_code, String(i.quantity), i.optional ? 'yes' : '', csvCell(i.note ?? '')].join(','),
    ),
  ].join('\n');
  const options = schools.map((s) => ({ value: s.id, label: `${s.name} (${s.city})` }));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            href={'/admin/booklists' as Route}
            className="text-sm text-brand-700 hover:underline"
          >
            ← {B.title}
          </Link>
          <h1 className="mt-1 text-2xl font-semibold">{b.title}</h1>
          <p className="text-sm text-ink-500">{b.schoolName}</p>
        </div>
        {b.status === 'published' && (
          <Link
            href={`/booklists/${b.id}` as Route}
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {B.view} →
          </Link>
        )}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardTitle className="mb-4">{B.edit}</CardTitle>
          <AdminForm action={saveBooklistAction} key={b.id}>
            <BooklistFields b={b} schools={options} notes={detail?.notes} />
          </AdminForm>
        </Card>
        <Card>
          <CardTitle className="mb-2">{B.csvTitle}</CardTitle>
          <p className="mb-3 text-xs text-ink-500">{B.csvHint}</p>
          <AdminForm
            action={importBooklistAction.bind(null, b.id)}
            submitLabel={B.saveItems}
            encType="multipart/form-data"
          >
            <textarea
              name="csv"
              rows={12}
              defaultValue={csv}
              aria-label={B.csvTitle}
              spellCheck={false}
              className="w-full rounded-xl border border-ink-300 p-2.5 font-mono text-xs"
              data-testid="booklist-csv"
            />
            <label className="block text-sm">
              <span className="mb-1 block text-ink-700">{B.csvFile}</span>
              <input type="file" name="file" accept=".csv,text/csv" className="text-sm" />
            </label>
          </AdminForm>
        </Card>
      </div>
      {detail && detail.lines.length > 0 && (
        <Card>
          <CardTitle className="mb-3">
            {B.items} · {format(B.itemsCount, { n: detail.lines.length })}
          </CardTitle>
          <ul className="divide-y divide-ink-100 text-sm">
            {detail.lines.map((l) => (
              <li key={l.skuId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{l.productName}</span>{' '}
                  <span className="text-ink-500">
                    {l.title} · {l.skuCode}
                  </span>
                  {l.note && <span className="block text-xs text-ink-500">{l.note}</span>}
                </span>
                <span className="flex items-center gap-3 text-ink-700">
                  <span className="text-xs">{l.optional ? B.optional : B.required}</span>
                  <span className="tabular-nums">× {l.quantity}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <CardTitle className="mb-1">{B.demand}</CardTitle>
        <p className="mb-3 text-xs text-ink-500">{B.demandHint}</p>
        <ul className="divide-y divide-ink-100 text-sm" data-testid="preorder-demand">
          <li className="grid grid-cols-[minmax(0,1fr)_5rem_5rem_5rem] gap-2 pb-2 text-xs font-medium text-ink-500">
            <span>{B.items}</span>
            <span className="text-right">{B.wanted}</span>
            <span className="text-right">{B.families}</span>
            <span className="text-right">{B.available}</span>
          </li>
          {demand.map((d) => (
            <li
              key={d.sku_code}
              className="grid grid-cols-[minmax(0,1fr)_5rem_5rem_5rem] gap-2 py-1.5"
            >
              <span className="truncate">{d.title}</span>
              <span className="text-right tabular-nums">{d.wanted}</span>
              <span className="text-right tabular-nums">{d.families}</span>
              <span
                className={`text-right tabular-nums ${d.available < d.wanted ? 'font-semibold text-danger' : ''}`}
              >
                {d.available}
              </span>
            </li>
          ))}
        </ul>
        {b.openPreorders > 0 && (
          <div className="mt-4">
            <AdminForm
              action={releasePreordersAction.bind(null, b.id)}
              submitLabel={B.release}
              variant="secondary"
            >
              {null}
            </AdminForm>
          </div>
        )}
      </Card>
      <Card>
        <p className="mb-3 text-sm text-ink-500">{format(B.confirmRemove, { name: b.title })}</p>
        <AdminForm
          action={deleteBooklistAction.bind(null, b.id)}
          submitLabel={B.remove}
          variant="danger"
        >
          {null}
        </AdminForm>
      </Card>
    </div>
  );
}
