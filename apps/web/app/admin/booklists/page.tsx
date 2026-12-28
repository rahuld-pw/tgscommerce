import Link from 'next/link';
import type { Route } from 'next';
import { adminBooklists, adminSchools, can, listShareLinks } from '@gk/core';
import { BulkDelete, RowCheck } from '@/components/admin/bulk-delete';
import { ShareListsCard } from '@/components/growth/share-lists-card';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { Badge, Card, CardTitle } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import { bulkDeleteBooklistsAction } from '@/app/admin/actions';
import { saveBooklistAction } from '@/app/admin/growth-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { BooklistFields } from '@/components/admin/booklist-form';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';

const B = t.growth.booklists;
const TONE = { draft: 'neutral', published: 'success', closed: 'warning' } as const;

/** School booklists and pre-orders (D-128). */
export default async function BooklistsAdminPage() {
  await classesReady();
  const { ctx } = await pageAdmin();
  const [lists, schools, brand] = await Promise.all([
    adminBooklists(ctx),
    adminSchools(ctx),
    siteBrand(),
  ]);
  const links = await listShareLinks(db(), {
    schoolId: null,
    appUrl: env().APP_URL,
    shop: brand.name,
  });
  const canDelete = can(ctx.actor, 'catalog.delete');
  const options = schools
    .filter((s) => s.active)
    .map((s) => ({ value: s.id, label: `${s.name} (${s.city})` }));
  const empty = (
    <Card>
      <p className="text-sm text-ink-500">{B.none}</p>
    </Card>
  );
  const list = (
    <ul className="grid gap-3 sm:grid-cols-2" data-testid="booklists">
      {lists.map((b) => (
        <li key={b.id} className="relative">
          <Link
            href={`/admin/booklists/${b.id}` as Route}
            className="group block h-full rounded-2xl border border-ink-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium uppercase tracking-wide text-ink-500">
                  {b.schoolName}
                </p>
                <p className="mt-0.5 font-semibold group-hover:text-brand-700">{b.title}</p>
              </div>
              <Badge tone={TONE[b.status]}>{B.statuses[b.status]}</Badge>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
              <span>{gradeLabel(b.grade)}</span>
              <span>{b.academicYear}</span>
              <span>{format(B.itemsCount, { n: b.itemCount })}</span>
              {b.openPreorders > 0 && (
                <span className="font-medium text-brand-700">
                  {format(B.preordersCount, { n: b.openPreorders })}
                </span>
              )}
              {b.earlyBirdBp && <span>−{b.earlyBirdBp / 100}%</span>}
            </div>
          </Link>
          {canDelete && (
            <span className="absolute right-3 bottom-3">
              <RowCheck id={b.id} label={format(t.admin.bulkDelete.row, { name: b.title })} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{B.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{B.intro}</p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <section aria-label={B.title} className="min-w-0">
          {canDelete ? (
            <BulkDelete action={bulkDeleteBooklistsAction} labels={t.admin.bulkDelete}>
              {lists.length === 0 ? empty : list}
            </BulkDelete>
          ) : lists.length === 0 ? (
            empty
          ) : (
            list
          )}
        </section>
        <Card>
          <CardTitle className="mb-4">{B.new}</CardTitle>
          <AdminForm action={saveBooklistAction}>
            <BooklistFields schools={options} />
          </AdminForm>
        </Card>
      </div>
      <ShareListsCard links={links} />
    </div>
  );
}
