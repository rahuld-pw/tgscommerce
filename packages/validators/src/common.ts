import { z } from 'zod';

/** Indian mobile number, normalised to E.164 (+91XXXXXXXXXX). Accepts 10 digits, 0-prefixed, or +91. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .transform((v) => v.replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .refine((v) => /^[6-9]\d{9}$/.test(v), { message: 'invalid_phone' })
  .transform((v) => `+91${v}`);

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, { message: 'invalid_pincode' });

export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, { message: 'invalid_otp' });

/** Money is always integer paise. */
export const paiseSchema = z.number().int().nonnegative();

export const uuidSchema = z.uuid();

export const emailSchema = z.email().trim().toLowerCase();

export const appRoles = [
  'customer',
  'store_staff',
  'store_manager',
  'delivery_agent',
  'central_admin',
  'super_admin',
  'school_partner',
] as const;
export const appRoleSchema = z.enum(appRoles);
export type AppRole = z.infer<typeof appRoleSchema>;

/** Grades: -2 Nursery, -1 LKG, 0 UKG, 1..12 (DECISIONS D-013). */
export const gradeSchema = z.number().int().min(-2).max(12);
export const gradeLabel = (g: number): string =>
  g === -2 ? 'Nursery' : g === -1 ? 'LKG' : g === 0 ? 'UKG' : `Class ${g}`;

/**
 * Turn a name into a URL slug: lowercase ASCII words joined by single hyphens
 * ("Class 5 – Maths & EVS" → "class-5-maths-evs"). Empty when nothing usable is left.
 */
export function slugify(name: string, max = 80): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}
