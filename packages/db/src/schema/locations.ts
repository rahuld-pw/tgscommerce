import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, pincodeType, timestamps } from './_helpers';
import { locationType, serviceMode } from './enums';

/** India pincode reference data (India Post directory). */
export const pincodes = pgTable(
  'pincodes',
  {
    pincode: pincodeType('pincode').primaryKey(),
    officeName: text('office_name'),
    city: text('city').notNull(),
    district: text('district').notNull(),
    state: text('state').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
  },
  (t) => [index('pincodes_city_idx').on(t.city), index('pincodes_district_idx').on(t.district)],
);

export type PickupHours = Partial<
  Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', [string, string][]>
>;

export const locations = pgTable(
  'locations',
  {
    id: id(),
    type: locationType('type').notNull(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    addressLine: text('address_line').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    pincode: pincodeType('pincode')
      .notNull()
      .references(() => pincodes.pincode),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    gstin: text('gstin'),
    legalName: text('legal_name'),
    phone: text('phone'),
    active: boolean('active').notNull().default(true),
    pickupEnabled: boolean('pickup_enabled').notNull().default(false),
    pickupHours: jsonb('pickup_hours').$type<PickupHours>().notNull().default({}),
    localDeliveryEnabled: boolean('local_delivery_enabled').notNull().default(false),
    localDeliveryRadiusKm: numeric('local_delivery_radius_km', { precision: 6, scale: 2 }),
    packSlaHours: integer('pack_sla_hours').notNull().default(24),
    /** Pickup slots (D-129): slot length and how many pickups fit in one; null = no slots. */
    pickupSlotMinutes: integer('pickup_slot_minutes'),
    pickupSlotCapacity: integer('pickup_slot_capacity'),
    /** Delivery windows (D-165): weekday → [start, end] windows (IST), and drops per window. */
    deliveryWindows: jsonb('delivery_windows').$type<PickupHours>(),
    deliveryWindowCapacity: integer('delivery_window_capacity'),
    /** Peak season: how many shipments the store aims to pack in a day (dashboard only). */
    dailyPackTarget: integer('daily_pack_target'),
    courierPickupRef: text('courier_pickup_ref'),
    ...timestamps(),
  },
  (t) => [
    index('locations_type_active_idx').on(t.type, t.active),
    index('locations_city_idx').on(t.city),
  ],
);

/** Which pincodes / cities / states a location serves, and how. Exactly one target per row. */
export const locationServiceAreas = pgTable(
  'location_service_areas',
  {
    id: id(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    mode: serviceMode('mode').notNull(),
    pincode: pincodeType('pincode').references(() => pincodes.pincode),
    city: text('city'),
    state: text('state'),
    allIndia: boolean('all_india').notNull().default(false),
    etaMinDays: smallint('eta_min_days').notNull().default(0),
    etaMaxDays: smallint('eta_max_days').notNull().default(0),
    active: boolean('active').notNull().default(true),
    /** `manual` rows are edited by admins; `radius` rows are regenerated from local_delivery_radius_km. */
    source: text('source').notNull().default('manual'),
    ...timestamps(),
  },
  (t) => [
    index('lsa_pincode_mode_idx').on(t.pincode, t.mode),
    index('lsa_city_mode_idx').on(t.city, t.mode),
    index('lsa_location_idx').on(t.locationId),
    check(
      'lsa_one_target',
      sql`(${t.pincode} is not null)::int + (${t.city} is not null)::int + (${t.state} is not null)::int + (${t.allIndia})::int = 1`,
    ),
    check('lsa_eta', sql`${t.etaMinDays} >= 0 and ${t.etaMaxDays} >= ${t.etaMinDays}`),
    check('lsa_source', sql`${t.source} in ('manual', 'radius')`),
  ],
);

export const schools = pgTable(
  'schools',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    locationId: uuid('location_id').references(() => locations.id),
    city: text('city').notNull(),
    board: text('board'),
    requiresVerification: boolean('requires_verification').notNull().default(false),
    /** Partner share of net sales for the school's lists, in basis points (D-132). */
    partnerShareBp: integer('partner_share_bp').notNull().default(0),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [index('schools_city_idx').on(t.city)],
);
