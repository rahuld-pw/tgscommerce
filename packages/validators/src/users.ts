import { z } from 'zod';
import { emailSchema, phoneSchema } from './common';

/** Roles an admin can grant. Customers need no grant (D-114). */
export const STAFF_ROLES = [
  'super_admin',
  'central_admin',
  'store_manager',
  'store_staff',
  'delivery_agent',
  'school_partner',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Roles tied to one location (a school store / campus or a warehouse). */
export const LOCATION_ROLES = ['store_manager', 'store_staff', 'delivery_agent'] as const;
/** Roles over the whole shop (every location). */
export const OVERALL_ROLES = ['super_admin', 'central_admin'] as const;

export const isLocationRole = (r: string): boolean =>
  (LOCATION_ROLES as readonly string[]).includes(r);

const optional = <T extends z.ZodType>(s: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), s.optional());

export const staffAccountInputSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2).max(100),
  phone: optional(phoneSchema),
  /** Staff sign in with a password at /staff/login; at least 12 characters. */
  password: optional(z.string().min(12).max(200)),
});
export type StaffAccountInput = z.input<typeof staffAccountInputSchema>;

export const roleGrantInputSchema = z
  .object({
    userId: z.uuid(),
    role: z.enum(STAFF_ROLES),
    locationId: optional(z.uuid()),
    schoolId: optional(z.uuid()),
  })
  .refine((v) => isLocationRole(v.role) === !!v.locationId, {
    message: 'location_required_for_store_roles_only',
    path: ['locationId'],
  })
  .refine((v) => (v.role === 'school_partner') === !!v.schoolId, {
    message: 'school_required_for_partners_only',
    path: ['schoolId'],
  });
export type RoleGrantInput = z.input<typeof roleGrantInputSchema>;

export const userListQuerySchema = z.object({
  q: optional(z.string().trim().max(100)),
  role: optional(z.enum(['staff', 'customers', ...STAFF_ROLES])),
  locationId: optional(z.uuid()),
  page: z.coerce.number().int().min(1).default(1),
});
export type UserListQuery = z.input<typeof userListQuerySchema>;
