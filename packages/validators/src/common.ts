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

/**
 * Class levels are numbers that give their order: by default -2 Nursery, -1 LKG, 0 UKG,
 * 1..12 (DECISIONS D-013). Admins rename, hide and add levels anywhere in GRADE_MIN..GRADE_MAX
 * (D-186); the names live in the `class_levels` setting and are loaded with `setClassLevels`.
 */
export const GRADE_MIN = -5;
export const GRADE_MAX = 20;
export const gradeSchema = z.number().int().min(GRADE_MIN).max(GRADE_MAX);

export interface ClassLevel {
  grade: number;
  label: string;
  active: boolean;
}
const builtinLabel = (g: number): string =>
  g === -2 ? 'Nursery' : g === -1 ? 'LKG' : g === 0 ? 'UKG' : g > 0 ? `Class ${g}` : `Level ${g}`;
export const DEFAULT_CLASS_LEVELS: readonly ClassLevel[] = Array.from({ length: 15 }, (_, i) => ({
  grade: i - 2,
  label: builtinLabel(i - 2),
  active: true,
}));

export const classLevelSchema = z.object({
  grade: gradeSchema,
  label: z.string().trim().min(1).max(40),
  active: z.boolean().default(true),
});
/** The `class_levels` setting: unique grades, sorted. */
export const classLevelsSchema = z
  .array(classLevelSchema)
  .min(1)
  .max(GRADE_MAX - GRADE_MIN + 1)
  .refine((l) => new Set(l.map((x) => x.grade)).size === l.length, { message: 'duplicate_grade' })
  .refine((l) => new Set(l.map((x) => x.label.toLowerCase())).size === l.length, {
    message: 'duplicate_class_name',
  })
  .transform((l) => [...l].sort((a, b) => a.grade - b.grade));

let levels: ClassLevel[] = [...DEFAULT_CLASS_LEVELS];
let byGrade = new Map(levels.map((l) => [l.grade, l]));

/** Use the admin's class names in this process (server: from the setting; app: from REST). */
export function setClassLevels(next: readonly ClassLevel[]) {
  levels = [...next].sort((a, b) => a.grade - b.grade);
  byGrade = new Map(levels.map((l) => [l.grade, l]));
}
/** All levels, hidden ones too, in order. */
export const classLevels = (): readonly ClassLevel[] => levels;
/** Levels shoppers and staff can pick, in order. */
export const activeGrades = (): number[] => levels.filter((l) => l.active).map((l) => l.grade);
export const gradeLabel = (g: number): string => byGrade.get(g)?.label ?? builtinLabel(g);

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
