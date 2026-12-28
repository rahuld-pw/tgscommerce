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
  | 'catalog.delete'
  | 'shop.reset'
  | 'locations.write'
  | 'schools.write'
  | 'pricing.write'
  | 'marketing.write'
  | 'content.write'
  | 'settings.write'
  | 'credits.manage'
  | 'approvals.decide'
  | 'users.manage'
  | 'payments.check'
  | 'tills.review'
  | 'help.manage'
  | 'bulk.manage'
  | 'reviews.manage'
  | 'reports.read'
  | 'audit.read'
  | 'notifications.manage'
  | 'integrations.manage';

const RULES: Record<Permission, (u: HasRoles) => boolean> = {
  'catalog.read': isAdmin,
  'catalog.write': isAdmin,
  'catalog.import': isAdmin,
  // Bulk delete removes rows for good: super admins only (D-195).
  'catalog.delete': isSuperAdmin,
  // Empties the shop's data (D-197).
  'shop.reset': isSuperAdmin,
  'schools.write': isAdmin,
  // Offers, coupons and shipping fees: central admins (SPEC §3).
  'pricing.write': isAdmin,
  // Hero slides, sponsored products and pop-ups (D-108).
  'marketing.write': isAdmin,
  // Footer, contact details and policy pages (D-113).
  'content.write': isAdmin,
  // Payment options at checkout (COD, pay at store) and loyalty rules (D-134, D-131).
  'settings.write': isAdmin,
  // Gift cards and school credit notes (D-158).
  'credits.manage': isAdmin,
  'approvals.decide': isAdmin,
  // Staff accounts and role grants; central admins may not grant admin roles (D-114).
  'users.manage': isAdmin,
  // Reports, the audit log and the notification outbox/templates: central admins (D-095).
  'payments.check': isAdmin,
  'tills.review': isAdmin,
  // Help requests from every store (D-174); store staff answer their own store's.
  'help.manage': isAdmin,
  // Bulk quotes and institution credit (D-180); review moderation (D-182).
  'bulk.manage': isAdmin,
  'reviews.manage': isAdmin,
  'reports.read': isAdmin,
  'audit.read': isAdmin,
  'notifications.manage': isAdmin,
  // Locations and service areas are super-admin territory.
  'locations.write': isSuperAdmin,
  // Provider keys (payments, couriers, SMS, email) are super-admin only (D-104).
  'integrations.manage': isSuperAdmin,
};

export function can(user: HasRoles | null | undefined, permission: Permission): boolean {
  return !!user && RULES[permission](user);
}

export function assertCan(user: HasRoles | null | undefined, permission: Permission): void {
  if (!can(user, permission)) throw forbidden(`missing permission ${permission}`);
}
