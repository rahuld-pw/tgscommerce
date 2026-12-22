import type { AuthProvider } from '@gk/auth';
import { isSuperAdmin } from '@gk/auth/roles';
import { and, eq, schema, sql, withServiceTx, withUserContext, writeAudit } from '@gk/db';
import {
  OVERALL_ROLES,
  roleGrantInputSchema,
  type RoleGrantInput,
  staffAccountInputSchema,
  type StaffAccountInput,
  type StaffRole,
  userListQuerySchema,
  type UserListQuery,
} from '@gk/validators';
import { assertCan } from '../authz';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { type AdminContext, adminTx, mapDbError } from './tx';

/** Creates (or finds) the login identity; the web passes its auth provider. */
export type IdentityCreator = Pick<AuthProvider, 'createUser'>;

export interface UserRoleView {
  id: string;
  role: StaffRole;
  locationId: string | null;
  locationCode: string | null;
  locationName: string | null;
  locationType: 'central_warehouse' | 'school_store' | null;
  /** School partners only (D-132). */
  schoolId: string | null;
  schoolName: string | null;
  createdAt: string;
}

export interface UserRow {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  isBlocked: boolean;
  createdAt: string;
  hasPassword: boolean;
  orders: number;
  roles: UserRoleView[];
}

const PAGE_SIZE = 25;
const isOverall = (r: string) => (OVERALL_ROLES as readonly string[]).includes(r);

/** Central admins manage location roles only; admin roles need a super admin (D-114). */
function assertMayGrant(ctx: AdminContext, role: string) {
  if (isOverall(role) && !isSuperAdmin(ctx.actor))
    throw forbidden('only a super admin can grant or remove admin roles');
}

async function rolesOf(ctx: AdminContext, userIds: string[]): Promise<Map<string, UserRoleView[]>> {
  const out = new Map<string, UserRoleView[]>();
  if (userIds.length === 0) return out;
  const rows = await withUserContext(ctx.db, { userId: ctx.actor.userId }, (tx) =>
    tx.execute<{
      id: string;
      user_id: string;
      role: StaffRole;
      location_id: string | null;
      code: string | null;
      name: string | null;
      type: 'central_warehouse' | 'school_store' | null;
      school_id: string | null;
      school_name: string | null;
      created_at: string;
    }>(sql`
      select r.id, r.user_id, r.role, r.location_id, l.code, l.name, l.type,
             r.school_id, s.name as school_name, r.created_at
      from user_roles r left join locations l on l.id = r.location_id
      left join schools s on s.id = r.school_id
      where r.user_id = any(${uuidArray(userIds)}) and r.role <> 'customer'
      order by array_position(array['super_admin','central_admin','store_manager','store_staff','delivery_agent','school_partner']::app_role[], r.role), l.name
    `),
  );
  for (const r of rows) {
    const list = out.get(r.user_id) ?? [];
    list.push({
      id: r.id,
      role: r.role,
      locationId: r.location_id,
      locationCode: r.code,
      locationName: r.name,
      locationType: r.type,
      schoolId: r.school_id,
      schoolName: r.school_name,
      createdAt: new Date(r.created_at).toISOString(),
    });
    out.set(r.user_id, list);
  }
  return out;
}

/** People with accounts: search by name, email or phone; filter by role or location. */
export async function listUsers(
  ctx: AdminContext,
  query: UserListQuery = {},
): Promise<{ rows: UserRow[]; total: number; page: number; pageSize: number }> {
  assertCan(ctx.actor, 'users.manage');
  const q = userListQuerySchema.parse(query);
  const like = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const digits = q.q?.replace(/\D/g, '') ?? '';
  const roleFilter =
    q.role === 'staff'
      ? sql`exists (select 1 from user_roles r where r.user_id = p.id and r.role <> 'customer')`
      : q.role === 'customers'
        ? sql`not exists (select 1 from user_roles r where r.user_id = p.id and r.role <> 'customer')`
        : q.role
          ? sql`exists (select 1 from user_roles r where r.user_id = p.id and r.role = ${q.role}::app_role)`
          : sql`true`;
  const locationFilter = q.locationId
    ? sql`exists (select 1 from user_roles r where r.user_id = p.id and r.location_id = ${q.locationId})`
    : sql`true`;
  const searchFilter = like
    ? sql`(p.full_name ilike ${like} or p.email::text ilike ${like}${
        digits.length >= 4 ? sql` or p.phone like ${`%${digits}%`}` : sql``
      })`
    : sql`true`;
  // Removed (anonymised) accounts have nothing left to show.
  const searchFilterAll = sql`${searchFilter} and (p.email is not null or p.phone is not null or p.full_name is not null)`;
  const offset = (q.page - 1) * PAGE_SIZE;

  const { rows, total } = await withUserContext(
    ctx.db,
    { userId: ctx.actor.userId },
    async (tx) => {
      const list = await tx.execute<{
        id: string;
        full_name: string | null;
        email: string | null;
        phone: string | null;
        is_blocked: boolean;
        created_at: string;
        orders: number;
        total: number;
      }>(sql`
      select p.id, p.full_name, p.email, p.phone, p.is_blocked, p.created_at,
        (select count(*)::int from orders o where o.user_id = p.id) as orders,
        count(*) over ()::int as total
      from profiles p
      where ${roleFilter} and ${locationFilter} and ${searchFilterAll}
      order by
        exists (select 1 from user_roles r where r.user_id = p.id and r.role <> 'customer') desc,
        p.created_at desc
      limit ${PAGE_SIZE} offset ${offset}
    `);
      return { rows: list, total: list[0]?.total ?? 0 };
    },
  );
  const ids = rows.map((r) => r.id);
  const [roles, withPassword] = await Promise.all([rolesOf(ctx, ids), passwordHolders(ctx, ids)]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone,
      isBlocked: r.is_blocked,
      createdAt: new Date(r.created_at).toISOString(),
      hasPassword: withPassword.has(r.id),
      orders: r.orders,
      roles: roles.get(r.id) ?? [],
    })),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
  };
}

/** Which of these users have a staff password (owner read: credentials are never exposed). */
async function passwordHolders(ctx: AdminContext, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await ctx.db.execute<{ user_id: string }>(
    sql`select user_id from user_credentials where user_id = any(${uuidArray(ids)})`,
  );
  return new Set(rows.map((r) => r.user_id));
}

export async function getUser(ctx: AdminContext, userId: string): Promise<UserRow> {
  assertCan(ctx.actor, 'users.manage');
  const [row] = await withUserContext(ctx.db, { userId: ctx.actor.userId }, (tx) =>
    tx.execute<{
      id: string;
      full_name: string | null;
      email: string | null;
      phone: string | null;
      is_blocked: boolean;
      created_at: string;
      orders: number;
    }>(sql`
      select p.id, p.full_name, p.email, p.phone, p.is_blocked, p.created_at,
        (select count(*)::int from orders o where o.user_id = p.id) as orders
      from profiles p where p.id = ${userId}
    `),
  );
  if (!row) throw notFound('user');
  const [roles, withPassword] = await Promise.all([
    rolesOf(ctx, [userId]),
    passwordHolders(ctx, [userId]),
  ]);
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    isBlocked: row.is_blocked,
    createdAt: new Date(row.created_at).toISOString(),
    hasPassword: withPassword.has(row.id),
    orders: row.orders,
    roles: roles.get(row.id) ?? [],
  };
}

/** True when the user holds an admin role (only super admins may change such accounts). */
async function holdsAdminRole(ctx: AdminContext, userId: string): Promise<boolean> {
  const rows = await ctx.db.execute<{ n: number }>(
    sql`select count(*)::int as n from user_roles where user_id = ${userId} and role in ('central_admin','super_admin')`,
  );
  return (rows[0]?.n ?? 0) > 0;
}

/**
 * Create a staff account (or pick up an existing one with that email) and set its name, phone
 * and optional password. Granting roles is a separate step. Owner connection: profiles and
 * credentials are not writable under RLS; the permission check and audit row come first.
 */
export async function createStaffAccount(
  ctx: AdminContext,
  identity: IdentityCreator,
  input: StaffAccountInput,
): Promise<{ userId: string; created: boolean }> {
  assertCan(ctx.actor, 'users.manage');
  const v = staffAccountInputSchema.parse(input);
  const existing = await ctx.db.query.profiles.findFirst({
    where: eq(schema.profiles.email, v.email),
  });
  if (
    existing &&
    v.password &&
    !isSuperAdmin(ctx.actor) &&
    (await holdsAdminRole(ctx, existing.id))
  )
    throw forbidden('only a super admin can set an admin password');
  if (v.phone) {
    const phoneOwner = await ctx.db.query.profiles.findFirst({
      where: eq(schema.profiles.phone, v.phone),
    });
    if (phoneOwner && phoneOwner.id !== existing?.id)
      throw conflict('that phone number belongs to another account');
  }
  let userId: string;
  try {
    const made = await identity.createUser({ email: v.email, password: v.password });
    userId = made.userId;
  } catch (e) {
    throw mapDbError(e);
  }
  await withServiceTx(ctx.db, async (tx) => {
    await tx
      .insert(schema.profiles)
      .values({ id: userId, email: v.email, phone: v.phone ?? null, fullName: v.fullName })
      .onConflictDoUpdate({
        target: schema.profiles.id,
        set: {
          fullName: v.fullName,
          ...(v.phone ? { phone: v.phone } : {}),
          updatedAt: sql`now()`,
        },
      });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: existing ? 'user.updated' : 'user.created',
      entityType: 'user',
      entityId: userId,
      after: {
        email: v.email,
        fullName: v.fullName,
        phone: v.phone ?? null,
        passwordSet: !!v.password,
      },
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
  });
  return { userId, created: !existing };
}

/** Set or replace a staff password (sign-in at /staff/login). */
export async function setStaffPassword(
  ctx: AdminContext,
  identity: IdentityCreator,
  userId: string,
  password: string,
): Promise<void> {
  assertCan(ctx.actor, 'users.manage');
  if (password.length < 12 || password.length > 200)
    throw invalid('the password needs at least 12 characters');
  const user = await getUser(ctx, userId);
  if (!user.email) throw invalid('this account has no email address, so it signs in with a code');
  if (!isSuperAdmin(ctx.actor) && user.roles.some((r) => isOverall(r.role)))
    throw forbidden('only a super admin can set an admin password');
  await identity.createUser({ email: user.email, password });
  await withServiceTx(ctx.db, (tx) =>
    writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'user.password_set',
      entityType: 'user',
      entityId: userId,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    }),
  );
}

/** Grant a role overall (admins) or at one location (warehouse or school store). */
export async function grantRole(ctx: AdminContext, input: RoleGrantInput): Promise<string> {
  const v = roleGrantInputSchema.parse(input);
  assertCan(ctx.actor, 'users.manage');
  assertMayGrant(ctx, v.role);
  return adminTx(ctx, 'users.manage', async (tx, audit) => {
    const profile = await tx.query.profiles.findFirst({ where: eq(schema.profiles.id, v.userId) });
    if (!profile) throw notFound('user');
    let locationCode: string | null = null;
    if (v.locationId) {
      const loc = await tx.query.locations.findFirst({
        where: eq(schema.locations.id, v.locationId),
      });
      if (!loc) throw notFound('location');
      if (!loc.active) throw invalid('that location is not active');
      locationCode = loc.code;
    }
    let schoolName: string | null = null;
    if (v.schoolId) {
      const school = await tx.query.schools.findFirst({ where: eq(schema.schools.id, v.schoolId) });
      if (!school) throw notFound('school');
      schoolName = school.name;
    }
    const dupe = await tx.query.userRoles.findFirst({
      where: and(
        eq(schema.userRoles.userId, v.userId),
        eq(schema.userRoles.role, v.role),
        v.locationId
          ? eq(schema.userRoles.locationId, v.locationId)
          : sql`${schema.userRoles.locationId} is null`,
        v.schoolId
          ? eq(schema.userRoles.schoolId, v.schoolId)
          : sql`${schema.userRoles.schoolId} is null`,
      ),
    });
    if (dupe) throw conflict('this person already has that role there');
    const [row] = await tx
      .insert(schema.userRoles)
      .values({
        userId: v.userId,
        role: v.role,
        locationId: v.locationId ?? null,
        schoolId: v.schoolId ?? null,
        grantedBy: ctx.actor.userId,
      })
      .returning({ id: schema.userRoles.id });
    await audit({
      action: 'staff.role_granted',
      entityType: 'user',
      entityId: v.userId,
      after: { role: v.role, locationCode, schoolName, via: 'admin' },
    });
    return row!.id;
  });
}

/** Remove a grant. Nobody can remove their own admin role or the last super admin. */
export async function revokeRole(ctx: AdminContext, grantId: string): Promise<void> {
  assertCan(ctx.actor, 'users.manage');
  const [grant] = await ctx.db
    .select()
    .from(schema.userRoles)
    .where(eq(schema.userRoles.id, grantId));
  if (!grant) throw notFound('role');
  assertMayGrant(ctx, grant.role);
  if (grant.userId === ctx.actor.userId && isOverall(grant.role))
    throw forbidden('you cannot remove your own admin role');
  await adminTx(ctx, 'users.manage', async (tx, audit) => {
    if (grant.role === 'super_admin') {
      const [n] = await tx.execute<{ n: number }>(
        sql`select count(*)::int as n from user_roles where role = 'super_admin'`,
      );
      if ((n?.n ?? 0) <= 1) throw conflict('the shop needs at least one super admin');
    }
    const loc = grant.locationId
      ? await tx.query.locations.findFirst({ where: eq(schema.locations.id, grant.locationId) })
      : null;
    await tx.delete(schema.userRoles).where(eq(schema.userRoles.id, grantId));
    await audit({
      action: 'staff.role_revoked',
      entityType: 'user',
      entityId: grant.userId,
      before: { role: grant.role, locationCode: loc?.code ?? null },
    });
  });
}

/** Block or unblock sign-in (a blocked account's sessions stop working at once). */
export async function setUserBlocked(
  ctx: AdminContext,
  userId: string,
  blocked: boolean,
): Promise<void> {
  assertCan(ctx.actor, 'users.manage');
  if (userId === ctx.actor.userId) throw forbidden('you cannot block your own account');
  if (!isSuperAdmin(ctx.actor) && (await holdsAdminRole(ctx, userId)))
    throw forbidden('only a super admin can block an admin');
  await withServiceTx(ctx.db, async (tx) => {
    const [row] = await tx
      .update(schema.profiles)
      .set({ isBlocked: blocked, updatedAt: sql`now()` })
      .where(eq(schema.profiles.id, userId))
      .returning({ id: schema.profiles.id });
    if (!row) throw notFound('user');
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: blocked ? 'user.blocked' : 'user.unblocked',
      entityType: 'user',
      entityId: userId,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
  });
}

/** Locations a role can be granted at, grouped by kind for the picker. */
export async function roleLocations(ctx: AdminContext) {
  assertCan(ctx.actor, 'users.manage');
  return ctx.db
    .select({
      id: schema.locations.id,
      code: schema.locations.code,
      name: schema.locations.name,
      type: schema.locations.type,
      city: schema.locations.city,
    })
    .from(schema.locations)
    .where(eq(schema.locations.active, true))
    .orderBy(schema.locations.type, schema.locations.name);
}

export type RemoveUserResult = 'deleted' | 'anonymised';

/**
 * Remove an account. A person with no orders, stock records or other history is deleted outright.
 * Anyone the business records still point at (orders, invoices, stock moves, audit) is
 * anonymised instead: name, email and phone are cleared, roles, password, sessions, devices,
 * students and saved addresses go, and the account is blocked. The email or phone can then sign
 * up again as a new account. Same guards as blocking, plus never the last super admin.
 */
export async function removeUser(ctx: AdminContext, userId: string): Promise<RemoveUserResult> {
  assertCan(ctx.actor, 'users.manage');
  if (userId === ctx.actor.userId) throw forbidden('you cannot remove your own account');
  if (!isSuperAdmin(ctx.actor) && (await holdsAdminRole(ctx, userId)))
    throw forbidden('only a super admin can remove an admin');
  return withServiceTx(ctx.db, async (tx) => {
    const [before] = await tx
      .select()
      .from(schema.profiles)
      .where(eq(schema.profiles.id, userId))
      .for('update');
    if (!before) throw notFound('user');
    const supers = await tx.execute<{ id: string }>(
      sql`select user_id as id from user_roles where role = 'super_admin' for update`,
    );
    if (supers.some((r) => r.id === userId) && supers.length <= 1)
      throw forbidden('the last super admin cannot be removed');

    let result: RemoveUserResult = 'deleted';
    try {
      // A savepoint: if anything still references the profile, roll back just this part.
      await tx.transaction(async (sp) => {
        await sp.delete(schema.profiles).where(eq(schema.profiles.id, userId));
      });
    } catch (e) {
      const err = e as { code?: string; cause?: { code?: string } };
      if ((err.cause?.code ?? err.code) !== '23503') throw e;
      result = 'anonymised';
      await tx.execute(sql`delete from user_roles where user_id = ${userId}`);
      await tx.execute(sql`delete from user_credentials where user_id = ${userId}`);
      await tx.execute(sql`delete from dev_credentials where user_id = ${userId}`);
      await tx.execute(sql`delete from push_tokens where user_id = ${userId}`);
      await tx.execute(sql`delete from student_profiles where user_id = ${userId}`);
      await tx.execute(
        sql`update auth_sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null`,
      );
      await tx
        .update(schema.profiles)
        .set({
          email: null,
          phone: null,
          fullName: null,
          defaultAddressId: null,
          isBlocked: true,
          marketingSmsConsent: false,
          whatsappConsent: false,
          emailUpdates: false,
          pushUpdates: false,
          updatedAt: sql`now()`,
        })
        .where(eq(schema.profiles.id, userId));
      // Orders keep their own copy of the address, so saved addresses can all go.
      await tx.execute(sql`delete from addresses where user_id = ${userId}`);
    }
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'user.removed',
      entityType: 'user',
      entityId: userId,
      // No personal data in the log: only what kind of account it was and what happened.
      after: { result, hadEmail: !!before.email, hadPhone: !!before.phone },
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
    return result;
  });
}
