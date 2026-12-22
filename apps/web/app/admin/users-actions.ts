'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  createStaffAccount,
  grantRole,
  revokeRole,
  setStaffPassword,
  removeUser,
  setUserBlocked,
} from '@gk/core';
import type { StaffRole } from '@gk/validators';
import { type FormState, runAdmin, str } from '@/server/admin-action';
import { authProvider } from '@/server/auth';
import { t } from '@/lib/i18n';

const PATHS = ['/admin/users'];

/** New staff account; on success go to its page to give it a role. */
export async function createStaffAction(_: FormState, fd: FormData): Promise<FormState> {
  let userId: string | null = null;
  const r = await runAdmin(async (ctx) => {
    const made = await createStaffAccount(ctx, authProvider(), {
      email: str(fd, 'email') ?? '',
      fullName: str(fd, 'fullName') ?? '',
      phone: str(fd, 'phone'),
      password: str(fd, 'password'),
    });
    userId = made.userId;
    return made.created ? t.users.created : t.users.updated;
  }, PATHS);
  if (r?.ok && userId) redirect(`/admin/users/${userId}?created=1` as Route);
  return r;
}

export async function grantRoleAction(
  userId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await grantRole(ctx, {
      userId,
      role: (str(fd, 'role') ?? '') as StaffRole,
      locationId: str(fd, 'role') === 'school_partner' ? undefined : str(fd, 'locationId'),
      schoolId: str(fd, 'role') === 'school_partner' ? str(fd, 'schoolId') : undefined,
    });
    return t.users.granted;
  }, PATHS);
}

export async function revokeRoleAction(grantId: string, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await revokeRole(ctx, grantId);
    return t.users.revoked;
  }, PATHS);
}

export async function setPasswordAction(
  userId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await setStaffPassword(ctx, authProvider(), userId, String(fd.get('password') ?? ''));
    return t.users.passwordSet;
  }, PATHS);
}

export async function setBlockedAction(
  userId: string,
  blocked: boolean,
  _: FormState,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await setUserBlocked(ctx, userId, blocked);
    return blocked ? t.users.blockedDone : t.users.unblockedDone;
  }, PATHS);
}

/** Delete or anonymise an account (see removeUser), then go back to the list. */
export async function removeUserAction(userId: string, _: FormState): Promise<FormState> {
  let result: string | null = null;
  const state = await runAdmin(async (ctx) => {
    result = await removeUser(ctx, userId);
  }, PATHS);
  if (result) redirect(`/admin/users?removed=${result}` as Route);
  return state;
}
