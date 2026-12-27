import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { childBooklists, listChildren, listMyOrders, listSchools } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { activeGrades, gradeLabel } from '@gk/validators';
import { removeChildAction, saveChildAction } from '@/app/actions/growth';
import { InlineForm } from '@/components/account/inline-form';
import { EmptyState, PageHead } from '@/components/account/page-head';
import { PlusIcon, SchoolIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { ChildReorder } from '@/components/account/child-reorder';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { classesReady } from '@/server/classes';

const R = t.growth.reorder;
const C = t.growth.children;
const input =
  'h-11 w-full rounded-2xl border border-ink-300 bg-white px-3 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none';

export const metadata: Metadata = { title: C.title, robots: { index: false } };

function ChildFields({
  child,
  schools,
}: {
  child?: {
    id: string;
    name: string;
    schoolId: string | null;
    grade: number | null;
    section: string | null;
    birthDate?: string | null;
  };
  schools: { id: string; name: string; city: string }[];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {child && <input type="hidden" name="id" value={child.id} />}
      <label className="text-sm sm:col-span-2">
        <span className="mb-1 block font-medium">{C.name}</span>
        <input name="name" required maxLength={60} defaultValue={child?.name} className={input} />
      </label>
      <label className="text-sm sm:col-span-2">
        <span className="mb-1 block font-medium">{C.school}</span>
        <select name="schoolId" defaultValue={child?.schoolId ?? ''} className={input}>
          <option value="">{C.noSchool}</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.city})
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-medium">{C.grade}</span>
        <select
          name="grade"
          defaultValue={
            child?.grade === null || child?.grade === undefined ? '' : String(child.grade)
          }
          className={input}
        >
          <option value="">—</option>
          {activeGrades().map((g) => (
            <option key={g} value={g}>
              {gradeLabel(g)}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-medium">{C.section}</span>
        <input name="section" maxLength={4} defaultValue={child?.section ?? ''} className={input} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-medium">{C.birthDate}</span>
        <input
          name="birthDate"
          type="date"
          defaultValue={child?.birthDate ?? ''}
          className={input}
        />
        <span className="mt-1 block text-xs text-ink-500">{C.birthDateHint}</span>
      </label>
    </div>
  );
}

/** Family account (D-135): children with school, class and section. */
export default async function ChildrenPage() {
  await classesReady();
  const user = await requireUser('/account/children');
  const [kids, schools, lists, orders] = await Promise.all([
    listChildren(db(), user.userId),
    listSchools(db()),
    childBooklists(db(), user.userId),
    listMyOrders(db(), user.userId, { limit: 20 }),
  ]);
  const pastOrders = orders.filter((o) => o.status !== 'cancelled');
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="min-w-0 space-y-3">
        <PageHead title={C.title} intro={C.intro} />
        {kids.length === 0 && <EmptyState icon={SchoolIcon} text={C.empty} />}
        {kids.map((k) => {
          const forChild = lists.find((x) => x.childId === k.id);
          const list = forChild?.current ?? null;
          const next = forChild?.next ?? null;
          return (
            <Card key={k.id} className="space-y-3 rounded-3xl" data-testid="child-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-accent-600 font-display text-lg font-bold text-white">
                    {k.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span>
                    <span className="block font-semibold">{k.name}</span>
                    <span className="block text-xs text-ink-500">
                      {[k.schoolName, k.grade !== null ? gradeLabel(k.grade) : null, k.section]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </div>
                {list && (
                  <Link
                    href={`/booklists/${list.id}` as Route}
                    className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700 hover:bg-brand-100"
                  >
                    {C.booklist} →
                  </Link>
                )}
              </div>
              {next && (
                <Link
                  href={`/booklists/${next.id}` as Route}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-br from-accent-50 to-white px-4 py-3 text-sm ring-1 ring-accent-100 hover:ring-accent-500"
                  data-testid="next-year-list"
                >
                  <span>
                    <span className="block font-semibold text-ink-900">
                      {format(R.nextYear, { title: next.title })}
                    </span>
                    <span className="text-ink-500">{R.nextYearHint}</span>
                  </span>
                  <span aria-hidden="true" className="text-accent-700">
                    →
                  </span>
                </Link>
              )}
              {pastOrders.length > 0 && (
                <details className="rounded-2xl bg-canvas px-4 py-3 text-sm ring-1 ring-ink-300/50">
                  <summary className="cursor-pointer font-semibold text-brand-700">
                    {R.fromOrder}
                  </summary>
                  <ChildReorder kidName={k.name} orders={pastOrders} />
                </details>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-brand-700">{t.admin.edit}</summary>
                <div className="mt-3 space-y-3">
                  <InlineForm action={saveChildAction} submitLabel={C.save}>
                    <ChildFields child={k} schools={schools} />
                  </InlineForm>
                  <InlineForm
                    action={removeChildAction.bind(null, k.id)}
                    submitLabel={C.remove}
                    variant="secondary"
                  />
                </div>
              </details>
            </Card>
          );
        })}
      </section>
      <Card className="h-fit rounded-3xl xl:sticky xl:top-24">
        <CardTitle className="mb-3 flex items-center gap-2">
          <PlusIcon className="size-5 text-brand-600" />
          {C.add}
        </CardTitle>
        <InlineForm action={saveChildAction} submitLabel={C.save} testId="add-child">
          <ChildFields schools={schools} />
        </InlineForm>
      </Card>
    </div>
  );
}
