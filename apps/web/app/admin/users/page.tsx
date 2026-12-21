import Link from 'next/link';
import type { Route } from 'next';
import { listUsers, roleLocations } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { createStaffAction } from '@/app/admin/users-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { RoleBadge } from '@/components/admin/role-badge';
import { SearchIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

export default async function UsersPage({ searchParams }: PageProps<'/admin/users'>) {
  const { ctx } = await pageAdmin();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const query = {
    q: one('q'),
    role: one('role') as never,
    locationId: one('location'),
    page: Number(one('page') ?? 1) || 1,
  };
  const [list, locations] = await Promise.all([
    listUsers(ctx, query).catch(() => listUsers(ctx, { page: 1 })),
    roleLocations(ctx),
  ]);
  const U = t.users;
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const href = (page: number) => {
    const p = new URLSearchParams();
    if (query.q) p.set('q', query.q);
    if (query.role) p.set('role', query.role);
    if (query.locationId) p.set('location', query.locationId);
    if (page > 1) p.set('page', String(page));
    const s = p.toString();
    return `/admin/users${s ? `?${s}` : ''}` as Route;
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1>{U.title}</h1>
          <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-sm font-semibold text-ink-700 tabular-nums">
            {list.total}
          </span>
        </div>
        <p className="max-w-3xl text-sm text-ink-500">{U.intro}</p>
        {(one('removed') === 'deleted' || one('removed') === 'anonymised') && (
          <p
            role="status"
            className="rounded-xl bg-green-50 px-4 py-3 text-sm font-medium text-success ring-1 ring-green-600/20"
          >
            {one('removed') === 'deleted' ? U.removedDeleted : U.removedAnonymised}
          </p>
        )}
        <form method="get" role="search" className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-500"
            />
            <input
              name="q"
              defaultValue={query.q}
              placeholder={U.search}
              aria-label={U.search}
              className="h-10 w-full rounded-full border border-ink-300 bg-white pr-4 pl-9 text-sm shadow-sm focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none"
            />
          </div>
          <select
            name="role"
            defaultValue={query.role ?? ''}
            aria-label={U.role}
            className="w-auto! min-w-40"
          >
            <option value="">{U.allPeople}</option>
            <option value="staff">{U.staffOnly}</option>
            <option value="customers">{U.customersOnly}</option>
            {(Object.keys(U.roleNames) as (keyof typeof U.roleNames)[]).map((r) => (
              <option key={r} value={r}>
                {U.roleNames[r]}
              </option>
            ))}
          </select>
          <select
            name="location"
            defaultValue={query.locationId ?? ''}
            aria-label={U.location}
            className="w-auto! min-w-44"
          >
            <option value="">{U.anyLocation}</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="h-10 rounded-full bg-ink-900 px-4 text-sm font-semibold text-white"
          >
            {t.panel.table.search}
          </button>
        </form>

        {list.rows.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-ink-300 bg-white p-10 text-center text-sm text-ink-500">
            {U.noResults}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="user-table">
              <thead>
                <tr>
                  <th>{U.columns.person}</th>
                  <th className="hidden md:table-cell">{U.columns.roles}</th>
                  <th className="hidden text-right md:table-cell">{U.columns.orders}</th>
                  <th className="hidden 2xl:table-cell">{U.columns.joined}</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-100 to-accent-50 text-sm font-bold text-brand-700"
                        >
                          {(u.fullName ?? u.email ?? u.phone ?? '?').trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <Link href={`/admin/users/${u.id}` as Route}>
                            {u.fullName ?? u.email ?? u.phone}
                          </Link>
                          <span className="block truncate text-xs text-ink-500">
                            {[u.email, u.phone].filter(Boolean).join(' · ')}
                          </span>
                          <span className="mt-1.5 flex flex-wrap gap-1.5 md:hidden">
                            {u.isBlocked && <Badge tone="danger">{U.blocked}</Badge>}
                            {u.roles.length === 0 ? (
                              <Badge tone="neutral">{U.customer}</Badge>
                            ) : (
                              u.roles.map((r) => <RoleBadge key={r.id} r={r} />)
                            )}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="hidden md:table-cell">
                      <div className="flex flex-wrap gap-1.5">
                        {u.isBlocked && <Badge tone="danger">{U.blocked}</Badge>}
                        {u.roles.length === 0 ? (
                          <Badge tone="neutral">{U.customer}</Badge>
                        ) : (
                          u.roles.map((r) => <RoleBadge key={r.id} r={r} />)
                        )}
                      </div>
                    </td>
                    <td className="hidden text-right tabular-nums md:table-cell">{u.orders}</td>
                    <td className="hidden whitespace-nowrap text-ink-500 2xl:table-cell">
                      {when(u.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="flex items-center justify-between text-sm" aria-label="Pages">
            {list.page > 1 ? (
              <Link href={href(list.page - 1)} className="font-semibold text-brand-700">
                ← {t.panel.table.previous}
              </Link>
            ) : (
              <span />
            )}
            <span className="text-ink-500">
              {format(t.panel.table.showing, {
                from: (list.page - 1) * list.pageSize + 1,
                to: Math.min(list.total, list.page * list.pageSize),
                total: list.total,
              })}
            </span>
            {list.page < pages ? (
              <Link href={href(list.page + 1)} className="font-semibold text-brand-700">
                {t.panel.table.next} →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>

      <Card className="space-y-3 xl:sticky xl:top-24">
        <CardTitle>{U.addStaff}</CardTitle>
        <p className="text-xs text-ink-500">{U.addStaffHint}</p>
        <AdminForm action={createStaffAction} submitLabel={U.create}>
          <Field name="fullName" label={U.fullName} required />
          <Field name="email" type="email" label={U.email} required />
          <Field name="phone" label={U.phone} inputMode="text" placeholder="98765 43210" />
          <Field name="password" type="password" label={U.password} hint={U.passwordHint} />
        </AdminForm>
      </Card>
    </div>
  );
}
