import { isAdmin, isSuperAdmin, type HasRoles } from '@gk/auth/roles';
import { forbidden } from './errors';

/**
 * Permission map for central operations (SPEC §3). Store-scoped permissions are checked with
 * canActAtLocation() in the services that need them.
 */
export type Permission =
  | 'catalog.read'
  | 'catalog.write'
  | 'catalog.import'
  | 'locations.write'
  | 'schools.write'
  | 'pricing.write';

const RULES: Record<Permission, (u: HasRoles) => boolean> = {
  'catalog.read': isAdmin,
  'catalog.write': isAdmin,
  'catalog.import': isAdmin,
  'schools.write': isAdmin,
  // Offers, coupons and shipping fees: central admins (SPEC §3).
  'pricing.write': isAdmin,
  // Locations and service areas are super-admin territory.
  'locations.write': isSuperAdmin,
};

export function can(user: HasRoles | null | undefined, permission: Permission): boolean {
  return !!user && RULES[permission](user);
}

export function assertCan(user: HasRoles | null | undefined, permission: Permission): void {
  if (!can(user, permission)) throw forbidden(`missing permission ${permission}`);
}
