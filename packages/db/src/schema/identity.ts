import { sql } from 'drizzle-orm';
import {
  date,
  boolean,
  check,
  doublePrecision,
  index,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, createdAt, id, pincodeType, timestamps, tstz } from './_helpers';
import { appRole } from './enums';
import { locations, pincodes, schools } from './locations';

/** One row per auth user. `id` equals the auth provider's user id (Supabase auth.users.id). */
export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(),
  phone: text('phone').unique(),
  email: citext('email').unique(),
  fullName: text('full_name'),
  locale: text('locale').notNull().default('en'),
  defaultAddressId: uuid('default_address_id'),
  marketingSmsConsent: boolean('marketing_sms_consent').notNull().default(false),
  whatsappConsent: boolean('whatsapp_consent').notNull().default(false),
  /** Order updates by email / push; on by default, the customer can turn them off. */
  emailUpdates: boolean('email_updates').notNull().default(true),
  pushUpdates: boolean('push_updates').notNull().default(true),
  consentUpdatedAt: tstz('consent_updated_at'),
  /** Share code for referrals (D-131), made on first use. */
  referralCode: text('referral_code').unique(),
  isBlocked: boolean('is_blocked').notNull().default(false),
  ...timestamps(),
});

/** Role grants. Store-scoped roles must carry a location. Every user is implicitly a customer. */
export const userRoles = pgTable(
  'user_roles',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    role: appRole('role').notNull(),
    locationId: uuid('location_id').references(() => locations.id),
    /** School partners (D-132) are scoped to one school. */
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
    grantedBy: uuid('granted_by').references(() => profiles.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('user_roles_unique').on(
      t.userId,
      t.role,
      sql`coalesce(${t.locationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      sql`coalesce(${t.schoolId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
    index('user_roles_user_idx').on(t.userId),
    index('user_roles_location_idx').on(t.locationId, t.role),
    check(
      'user_roles_location_required',
      sql`(${t.role} in ('store_staff','store_manager','delivery_agent')) = (${t.locationId} is not null)`,
    ),
    check(
      'user_roles_school_required',
      sql`(${t.role}::text = 'school_partner') = (${t.schoolId} is not null)`,
    ),
  ],
);

export const studentProfiles = pgTable(
  'student_profiles',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    schoolId: uuid('school_id').references(() => schools.id),
    grade: smallint('grade'),
    board: text('board'),
    section: text('section'),
    /** For the birthday treat (D-190); optional. */
    birthDate: date('birth_date'),
    ...timestamps(),
  },
  (t) => [
    index('student_profiles_user_idx').on(t.userId),
    check('student_profiles_grade', sql`${t.grade} is null or ${t.grade} between -5 and 20`),
  ],
);

export const addresses = pgTable(
  'addresses',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    label: text('label'),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    line1: text('line1').notNull(),
    line2: text('line2'),
    landmark: text('landmark'),
    city: text('city').notNull(),
    state: text('state').notNull(),
    pincode: pincodeType('pincode')
      .notNull()
      .references(() => pincodes.pincode),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    isDefault: boolean('is_default').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index('addresses_user_idx').on(t.userId),
    uniqueIndex('addresses_one_default')
      .on(t.userId)
      .where(sql`${t.isDefault}`),
  ],
);

export const pushTokens = pgTable(
  'push_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    platform: text('platform').notNull(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index('push_tokens_user_idx').on(t.userId)],
);
