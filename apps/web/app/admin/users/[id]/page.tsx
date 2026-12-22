import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isSuperAdmin } from '@gk/auth/roles';
import { adminSchools, DomainError, getUser, roleLocations } from '@gk/core';
import { LOCATION_ROLES, STAFF_ROLES } from '@gk/validators';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  grantRoleAction,
  revokeRoleAction,
  removeUserAction,
  setBlockedAction,
  setPasswordAction,
} from '@/app/admin/users-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { RoleBadge } from '@/components/admin/role-badge';
import { ChevronLeftIcon } from '@/components/icons';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function UserPage({ params, searchParams }: PageProps<'/admin/users/[id]'>) {
  const { ctx, user: me } = await pageAdmin();
  const { id } = await params;
  const { created } = await searchParams;
  const user = await getUser(ctx, id).catch((e: unknown) => {
    if (e instanceof DomainError && e.code === 'not_found') notFound();
    throw e;
  });
  const [locations, schools] = await Promise.all([roleLocations(ctx), adminSchools(ctx)]);
  const U = t.users;
  const superAdmin = isSuperAdmin(me);
  const defaultRole = 'store_staff';
  const grantable = STAFF_ROLES.filter(
    (r) => superAdmin || (LOCATION_ROLES as readonly string[]).includes(r),
  );
  const byType = Map.groupBy(locations, (l) => l.type);
  const isMe = me.userId === user.id;

  return (
    <div className="space-y-5">
      <Link
        href="/admin/users"
        className="inline-flex items-center gap-1 text-sm font-medium text-ink-500 hover:text-ink-900"
      >
        <ChevronLeftIcon className="size-4" aria-hidden="true" />
        {U.back}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1>{user.fullName ?? user.email ?? user.phone}</h1>
        {user.isBlocked ? (
          <Badge tone="danger">{U.blocked}</Badge>
        ) : (
          <Badge tone="success">{U.active}</Badge>
        )}
      </div>
      {created && (
        <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-success">
          {U.created}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <div className="space-y-6">
          <Card className="space-y-4" data-testid="user-roles">
            <CardTitle>{U.rolesTitle}</CardTitle>
            {user.roles.length === 0 ? (
              <p className="text-sm text-ink-500">{U.noRoles}</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {user.roles.map((r) => {
                  const canRemove =
                    (superAdmin || (LOCATION_ROLES as readonly string[]).includes(r.role)) &&
                    !(isMe && !(LOCATION_ROLES as readonly string[]).includes(r.role));
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <RoleBadge r={r} />
                        <p className="text-xs text-ink-500">
                          {r.locationType
                            ? `${U.locationGroups[r.locationType]} · ${r.locationCode}`
                            : U.overall}{' '}
                          — {U.roleHelp[r.role]}
                        </p>
                      </div>
                      {canRemove && (
                        <AdminForm
                          action={revokeRoleAction.bind(null, r.id)}
                          submitLabel={U.revoke}
                          variant="secondary"
                          className="flex items-center"
                        >
                          {null}
                        </AdminForm>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card className="space-y-4">
            <CardTitle>{U.grantTitle}</CardTitle>
            {!superAdmin && <p className="text-xs text-ink-500">{U.superOnly}</p>}
            <AdminForm action={grantRoleAction.bind(null, user.id)} submitLabel={U.grant}>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium text-ink-900">{U.role}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {grantable.map((r) => (
                    <label
                      key={r}
                      className="flex cursor-pointer gap-3 rounded-xl border border-ink-300/70 bg-white p-3 text-sm has-checked:border-brand-500 has-checked:bg-brand-50"
                    >
                      <input
                        type="radio"
                        name="role"
                        value={r}
                        required
                        defaultChecked={r === defaultRole}
                        className="mt-0.5 accent-brand-600"
                      />
                      <span>
                        <span className="block font-semibold">{U.roleNames[r]}</span>
                        <span className="block text-xs text-ink-500">{U.roleHelp[r]}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="space-y-1.5">
                <label htmlFor="f-locationId" className="text-sm font-medium text-ink-900">
                  {U.location}
                </label>
                <select id="f-locationId" name="locationId" defaultValue="">
                  <option value="">{U.chooseLocation}</option>
                  {(['school_store', 'central_warehouse'] as const).map((type) =>
                    byType.get(type)?.length ? (
                      <optgroup key={type} label={U.locationGroups[type]}>
                        {byType.get(type)!.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name} ({l.code}, {l.city})
                          </option>
                        ))}
                      </optgroup>
                    ) : null,
                  )}
                </select>
                <p className="text-xs text-ink-500">{U.locationHint}</p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="f-schoolId" className="text-sm font-medium text-ink-900">
                  {t.growth.booklists.school}
                </label>
                <select id="f-schoolId" name="schoolId" defaultValue="">
                  <option value="">—</option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-ink-500">{U.schoolHint}</p>
              </div>
            </AdminForm>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="space-y-2">
            <CardTitle>{U.profile}</CardTitle>
            <dl className="space-y-1 text-sm">
              {user.email && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.auth.emailLabel}</dt>
                  <dd className="truncate">{user.email}</dd>
                </div>
              )}
              {user.phone && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.auth.phoneLabel}</dt>
                  <dd>{user.phone}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">{U.columns.orders}</dt>
                <dd className="tabular-nums">{user.orders}</dd>
              </div>
            </dl>
            <p className="text-xs text-ink-500">
              {user.hasPassword ? U.hasPassword : U.noPassword}
            </p>
          </Card>

          {user.email && (
            <Card className="space-y-3">
              <CardTitle>{U.passwordTitle}</CardTitle>
              <AdminForm
                action={setPasswordAction.bind(null, user.id)}
                submitLabel={U.setPassword}
                resetOnSuccess
              >
                <Field
                  name="password"
                  type="password"
                  label={U.password}
                  required
                  hint={U.passwordHint}
                />
              </AdminForm>
            </Card>
          )}

          {!isMe && (
            <Card className="space-y-3">
              <CardTitle>{U.blockTitle}</CardTitle>
              <p className="text-xs text-ink-500">{U.blockHint}</p>
              <AdminForm
                action={setBlockedAction.bind(null, user.id, !user.isBlocked)}
                submitLabel={user.isBlocked ? U.unblock : U.block}
                variant={user.isBlocked ? 'secondary' : 'danger'}
              >
                {null}
              </AdminForm>
            </Card>
          )}

          {!isMe && (
            <Card className="space-y-3 ring-1 ring-red-600/15" data-testid="remove-user">
              <CardTitle>{U.removeTitle}</CardTitle>
              <p className="text-xs text-ink-500">{U.removeHint}</p>
              <AdminForm
                action={removeUserAction.bind(null, user.id)}
                submitLabel={U.remove}
                variant="danger"
              >
                <label className="gk-check">
                  <input type="checkbox" name="confirm" required />
                  <span>{U.removeConfirm}</span>
                </label>
              </AdminForm>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
