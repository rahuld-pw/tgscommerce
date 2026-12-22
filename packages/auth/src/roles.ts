import type { AppRole } from '@gk/validators';
import type { RoleGrant } from './types';

/** Pure role helpers, safe to import from client code (no server deps). */
export const STORE_ROLES: readonly AppRole[] = ['store_staff', 'store_manager'];
export const ADMIN_ROLES: readonly AppRole[] = ['central_admin', 'super_admin'];

export interface HasRoles {
  roles: RoleGrant[];
}

export function hasRole(
  user: HasRoles | null | undefined,
  role: AppRole,
  locationId?: string,
): boolean {
  if (!user) return false;
  if (role === 'customer') return true;
  return user.roles.some(
    (g) => g.role === role && (locationId === undefined || g.locationId === locationId),
  );
}

export function hasAnyRole(user: HasRoles | null | undefined, roles: readonly AppRole[]): boolean {
  return roles.some((r) => hasRole(user, r));
}

export function isAdmin(user: HasRoles | null | undefined): boolean {
  return hasAnyRole(user, ADMIN_ROLES);
}

export function isSuperAdmin(user: HasRoles | null | undefined): boolean {
  return hasRole(user, 'super_admin');
}

/** Locations where the user may act as store staff (managers included). */
export function staffLocationIds(user: HasRoles | null | undefined): string[] {
  if (!user) return [];
  return [
    ...new Set(
      user.roles
        .filter((g) => STORE_ROLES.includes(g.role) && g.locationId)
        .map((g) => g.locationId!),
    ),
  ];
}

export function managerLocationIds(user: HasRoles | null | undefined): string[] {
  if (!user) return [];
  return [
    ...new Set(
      user.roles
        .filter((g) => g.role === 'store_manager' && g.locationId)
        .map((g) => g.locationId!),
    ),
  ];
}

export function agentLocationIds(user: HasRoles | null | undefined): string[] {
  if (!user) return [];
  return [
    ...new Set(
      user.roles
        .filter((g) => g.role === 'delivery_agent' && g.locationId)
        .map((g) => g.locationId!),
    ),
  ];
}

/** Store staff/managers may act at their own locations; admins anywhere. */
export function canActAtLocation(
  user: HasRoles | null | undefined,
  locationId: string,
  opts: { managerOnly?: boolean } = {},
): boolean {
  if (isAdmin(user)) return true;
  return (opts.managerOnly ? managerLocationIds(user) : staffLocationIds(user)).includes(
    locationId,
  );
}

/** Which panel areas the user can open. */
/** Schools whose partner dashboard the user may see (D-132). */
export function partnerSchoolIds(user: HasRoles | null | undefined): string[] {
  if (!user) return [];
  return [
    ...new Set(
      user.roles
        .filter((r) => r.role === 'school_partner' && r.schoolId)
        .map((r) => r.schoolId as string),
    ),
  ];
}

export function panelAccess(user: HasRoles | null | undefined): {
  admin: boolean;
  store: boolean;
  agent: boolean;
  partner: boolean;
} {
  return {
    admin: isAdmin(user),
    store: isAdmin(user) || staffLocationIds(user).length > 0,
    agent: isAdmin(user) || agentLocationIds(user).length > 0,
    partner: isAdmin(user) || partnerSchoolIds(user).length > 0,
  };
}
