import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, createdAt, id, timestamps, tstz } from './_helpers';
import { couponType, discountType, redemptionStatus, scopeType, serviceMode } from './enums';
import { profiles } from './identity';

/** A named campaign; its time-boxed tiers live in offer_tiers. */
export const offerCampaigns = pgTable('offer_campaigns', {
  id: id(),
  name: text('name').notNull(),
  description: text('description'),
  priority: integer('priority').notNull().default(0),
  stackableWithCoupons: boolean('stackable_with_coupons').notNull().default(true),
  combinable: boolean('combinable').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by').references(() => profiles.id),
  ...timestamps(),
});

/**
 * Tiers of a campaign. `[starts_at, ends_at)` half-open, stored UTC (admin enters IST).
 * Non-overlap within a campaign is enforced by an exclusion constraint (migration 0002).
 * `value` is basis points for percent, paise for flat.
 */
export const offerTiers = pgTable(
  'offer_tiers',
  {
    id: id(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => offerCampaigns.id, { onDelete: 'cascade' }),
    startsAt: tstz('starts_at').notNull(),
    endsAt: tstz('ends_at'),
    discountType: discountType('discount_type').notNull(),
    value: integer('value').notNull(),
    maxDiscountPaise: integer('max_discount_paise'),
    label: text('label'),
    ...timestamps(),
  },
  (t) => [
    index('offer_tiers_campaign_idx').on(t.campaignId),
    index('offer_tiers_window_idx').on(t.startsAt, t.endsAt),
    check('offer_tiers_window', sql`${t.endsAt} is null or ${t.endsAt} > ${t.startsAt}`),
    check(
      'offer_tiers_value',
      sql`${t.value} > 0 and (${t.discountType} <> 'percent' or ${t.value} <= 10000)`,
    ),
  ],
);

export const offerScopes = pgTable(
  'offer_scopes',
  {
    id: id(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => offerCampaigns.id, { onDelete: 'cascade' }),
    scope: scopeType('scope').notNull(),
    refId: uuid('ref_id'),
    grade: smallint('grade'),
  },
  (t) => [
    index('offer_scopes_campaign_idx').on(t.campaignId),
    index('offer_scopes_ref_idx').on(t.scope, t.refId),
    check(
      'offer_scopes_target',
      sql`(${t.scope} = 'all' and ${t.refId} is null and ${t.grade} is null)
       or (${t.scope} = 'grade' and ${t.grade} is not null and ${t.refId} is null)
       or (${t.scope} not in ('all','grade') and ${t.refId} is not null)`,
    ),
  ],
);

export const coupons = pgTable(
  'coupons',
  {
    id: id(),
    code: citext('code').notNull().unique(),
    description: text('description'),
    type: couponType('type').notNull(),
    value: integer('value').notNull().default(0),
    maxDiscountPaise: integer('max_discount_paise'),
    minOrderPaise: integer('min_order_paise').notNull().default(0),
    startsAt: tstz('starts_at').notNull(),
    endsAt: tstz('ends_at'),
    usageLimit: integer('usage_limit'),
    perUserLimit: integer('per_user_limit'),
    firstOrderOnly: boolean('first_order_only').notNull().default(false),
    stackableWithOffers: boolean('stackable_with_offers').notNull().default(true),
    allowedSchoolIds: uuid('allowed_school_ids').array(),
    allowedSegments: text('allowed_segments').array(),
    /** A personal coupon (points redemption, D-131): only this user may use it. */
    ownerUserId: uuid('owner_user_id').references(() => profiles.id, { onDelete: 'cascade' }),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    check('coupons_window', sql`${t.endsAt} is null or ${t.endsAt} > ${t.startsAt}`),
    check(
      'coupons_percent',
      sql`${t.type} <> 'percent' or (${t.value} > 0 and ${t.value} <= 10000)`,
    ),
  ],
);

export const couponScopes = pgTable(
  'coupon_scopes',
  {
    id: id(),
    couponId: uuid('coupon_id')
      .notNull()
      .references(() => coupons.id, { onDelete: 'cascade' }),
    scope: scopeType('scope').notNull(),
    refId: uuid('ref_id'),
    grade: smallint('grade'),
  },
  (t) => [index('coupon_scopes_coupon_idx').on(t.couponId)],
);

export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: id(),
    couponId: uuid('coupon_id')
      .notNull()
      .references(() => coupons.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id),
    checkoutSessionId: uuid('checkout_session_id').notNull(),
    orderId: uuid('order_id'),
    discountPaise: integer('discount_paise').notNull(),
    status: redemptionStatus('status').notNull().default('reserved'),
    ...timestamps(),
  },
  (t) => [
    index('coupon_redemptions_coupon_status_idx').on(t.couponId, t.status),
    index('coupon_redemptions_user_idx').on(t.couponId, t.userId, t.status),
  ],
);

export const shippingFeeRules = pgTable(
  'shipping_fee_rules',
  {
    id: id(),
    mode: serviceMode('mode').notNull(),
    weightFromG: integer('weight_from_g').notNull().default(0),
    weightToG: integer('weight_to_g'),
    feePaise: integer('fee_paise').notNull(),
    /** fee_paise covers the first `step_g` above weight_from_g; each further started step adds step_fee_paise. */
    stepG: integer('step_g'),
    stepFeePaise: integer('step_fee_paise'),
    freeAbovePaise: integer('free_above_paise'),
    priority: integer('priority').notNull().default(0),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [index('shipping_fee_rules_mode_idx').on(t.mode, t.active)],
);

/** Key/value settings and feature flags. */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  description: text('description'),
  updatedBy: uuid('updated_by').references(() => profiles.id),
  createdAt: createdAt(),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});
