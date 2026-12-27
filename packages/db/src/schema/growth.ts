import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pincodeType, timestamps, tstz } from './_helpers';
import { categories, skus } from './catalog';
import { profiles, studentProfiles } from './identity';
import { locations, schools } from './locations';
import { coupons, offerCampaigns } from './pricing';
import { orders, refunds } from './orders';

/**
 * A school's official list for one class and year (D-128). Parents buy the whole list in one
 * go; before stock arrives they can pre-order it. An early-bird discount is an offer campaign
 * scoped to the list's SKUs (kept in step by the booklist service).
 */
export const booklists = pgTable(
  'booklists',
  {
    id: id(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    grade: smallint('grade').notNull(),
    /** e.g. "2027-28". */
    academicYear: text('academic_year').notNull(),
    title: text('title').notNull(),
    /** draft (admins only), published (shoppers see it), closed (hidden from the shop). */
    status: text('status').notNull().default('draft'),
    /** Accept pre-orders (no payment) for this list. */
    preorderOpen: boolean('preorder_open').notNull().default(false),
    earlyBirdBp: integer('early_bird_bp'),
    earlyBirdUntil: tstz('early_bird_until'),
    offerCampaignId: uuid('offer_campaign_id').references(() => offerCampaigns.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    /** Short code for the WhatsApp link `/l/<code>`, made on first share (D-169). */
    shareCode: text('share_code'),
    /** Times a shared link was opened (link previews excluded). */
    shareOpens: integer('share_opens').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('booklists_share_code_uq').on(t.shareCode),
    uniqueIndex('booklists_school_grade_year').on(t.schoolId, t.grade, t.academicYear),
    check('booklists_status', sql`${t.status} in ('draft', 'published', 'closed')`),
    check('booklists_grade', sql`${t.grade} between -5 and 20`),
    check(
      'booklists_early_bird',
      sql`${t.earlyBirdBp} is null or (${t.earlyBirdBp} > 0 and ${t.earlyBirdBp} <= 5000)`,
    ),
  ],
);

export const booklistItems = pgTable(
  'booklist_items',
  {
    id: id(),
    booklistId: uuid('booklist_id')
      .notNull()
      .references(() => booklists.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull().default(1),
    optional: boolean('optional').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    note: text('note'),
  },
  (t) => [
    uniqueIndex('booklist_items_unique').on(t.booklistId, t.skuId),
    check('booklist_items_qty', sql`${t.quantity} between 1 and 50`),
  ],
);

/** A parent's pre-order of a booklist: a commitment without payment, released when stock is in. */
export const preorders = pgTable(
  'preorders',
  {
    id: id(),
    booklistId: uuid('booklist_id')
      .notNull()
      .references(() => booklists.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').references(() => studentProfiles.id, { onDelete: 'set null' }),
    /** open → notified (stock is in, the customer was told) → converted / cancelled. */
    status: text('status').notNull().default('open'),
    notifiedAt: tstz('notified_at'),
    convertedAt: tstz('converted_at'),
    ...timestamps(),
  },
  (t) => [
    index('preorders_booklist_idx').on(t.booklistId, t.status),
    index('preorders_user_idx').on(t.userId),
    check('preorders_status', sql`${t.status} in ('open', 'notified', 'converted', 'cancelled')`),
  ],
);

export const preorderItems = pgTable(
  'preorder_items',
  {
    preorderId: uuid('preorder_id')
      .notNull()
      .references(() => preorders.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.preorderId, t.skuId] }),
    check('preorder_items_qty', sql`${t.quantity} between 1 and 50`),
  ],
);

/** Points: an append-only ledger; the balance is the sum (D-131). */
export const loyaltyLedger = pgTable(
  'loyalty_ledger',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    points: integer('points').notNull(),
    /** earn (order completed), redeem (turned into a coupon), referral, reversal (refund), adjust. */
    kind: text('kind').notNull(),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    refundId: uuid('refund_id').references(() => refunds.id, { onDelete: 'set null' }),
    couponId: uuid('coupon_id').references(() => coupons.id, { onDelete: 'set null' }),
    referralId: uuid('referral_id'),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('loyalty_ledger_user_idx').on(t.userId, t.createdAt.desc()),
    uniqueIndex('loyalty_ledger_earn_once')
      .on(t.orderId)
      .where(sql`${t.kind} = 'earn'`),
    uniqueIndex('loyalty_ledger_reversal_once')
      .on(t.refundId)
      .where(sql`${t.kind} = 'reversal'`),
    uniqueIndex('loyalty_ledger_referral_once')
      .on(t.referralId, t.userId)
      .where(sql`${t.kind} = 'referral'`),
    check('loyalty_ledger_points', sql`${t.points} <> 0`),
    check(
      'loyalty_ledger_kind',
      sql`${t.kind} in ('earn', 'redeem', 'referral', 'reversal', 'adjust')`,
    ),
  ],
);

/** Who brought whom (one referrer per new customer); rewarded on the new customer's first completed order. */
export const referrals = pgTable(
  'referrals',
  {
    id: id(),
    referrerId: uuid('referrer_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    refereeId: uuid('referee_id')
      .notNull()
      .unique()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    rewardedAt: tstz('rewarded_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('referrals_referrer_idx').on(t.referrerId),
    check('referrals_status', sql`${t.status} in ('pending', 'rewarded', 'void')`),
    check('referrals_not_self', sql`${t.referrerId} <> ${t.refereeId}`),
  ],
);

/** Mid-year refill reminder campaigns (D-133): sent once on `send_on` to matching parents. */
export const refillReminders = pgTable(
  'refill_reminders',
  {
    id: id(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    link: text('link').notNull().default('/'),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
    gradeMin: smallint('grade_min'),
    gradeMax: smallint('grade_max'),
    sendOn: date('send_on').notNull(),
    status: text('status').notNull().default('scheduled'),
    sentCount: integer('sent_count').notNull().default(0),
    sentAt: tstz('sent_at'),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('refill_reminders_due_idx').on(t.status, t.sendOn),
    check('refill_reminders_status', sql`${t.status} in ('scheduled', 'sent', 'cancelled')`),
    check('refill_reminders_link', sql`${t.link} like '/%' and ${t.link} not like '//%'`),
  ],
);

/**
 * "Notify me when it's back" (D-168): a customer waits for a sold-out SKU at their pincode. The
 * `stock-alerts` job sends one message when it is in stock there, then the alert is done.
 */
export const stockAlerts = pgTable(
  'stock_alerts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id, { onDelete: 'cascade' }),
    pincode: pincodeType('pincode').notNull(),
    status: text('status').notNull().default('waiting'),
    notifiedAt: tstz('notified_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('stock_alerts_waiting_uq')
      .on(t.userId, t.skuId)
      .where(sql`${t.status} = 'waiting'`),
    index('stock_alerts_sku_idx').on(t.skuId, t.status),
    index('stock_alerts_user_idx').on(t.userId),
    check(
      'stock_alerts_status',
      sql`${t.status} in ('waiting', 'notified', 'cancelled', 'expired')`,
    ),
  ],
);

/**
 * Pack ahead (D-170): a store packs a pre-order's bag before the season and sets its stock
 * aside (ledger `reservation`, ref `preorder`). The hold ends when the family orders it, the
 * pre-order is cancelled, staff unpack it or it expires.
 */
export const preorderPacks = pgTable(
  'preorder_packs',
  {
    id: id(),
    packNo: text('pack_no').notNull().unique(),
    preorderId: uuid('preorder_id')
      .notNull()
      .references(() => preorders.id, { onDelete: 'cascade' }),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    /** packed (stock held) → released. */
    status: text('status').notNull().default('packed'),
    /** What is held: [{ skuId, quantity }]. */
    items: jsonb('items').$type<{ skuId: string; quantity: number }[]>().notNull(),
    packedBy: uuid('packed_by').references(() => profiles.id, { onDelete: 'set null' }),
    packedAt: tstz('packed_at').notNull().defaultNow(),
    releasedAt: tstz('released_at'),
    /** unpacked | cancelled | ordered | expired */
    releaseReason: text('release_reason'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('preorder_packs_live_uq')
      .on(t.preorderId)
      .where(sql`${t.status} = 'packed'`),
    index('preorder_packs_location_idx').on(t.locationId, t.status),
    check('preorder_packs_status', sql`${t.status} in ('packed', 'released')`),
    check(
      'preorder_packs_reason',
      sql`${t.releaseReason} is null or ${t.releaseReason} in ('unpacked', 'cancelled', 'ordered', 'expired')`,
    ),
  ],
);

/**
 * Scratch cards and spin-the-wheel (D-187): one play per customer per kind. The server picks
 * the prize and makes a personal one-use coupon for it; the shopper's device never decides.
 */
export const prizeDraws = pgTable(
  'prize_draws',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    /** The first order that earned a scratch card. */
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    /** What was won: label, flat or percent or none, value (paise or basis points). */
    prize: jsonb('prize').notNull(),
    couponId: uuid('coupon_id').references(() => coupons.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('prize_draws_user_kind_uq').on(t.userId, t.kind),
    index('prize_draws_created_idx').on(t.createdAt),
    check('prize_draws_kind', sql`${t.kind} in ('scratch', 'spin')`),
  ],
);

/**
 * Birthday treats (D-190): one personal coupon per child per year, made on the child's birthday
 * (IST) by job `birthday-treats`.
 */
export const birthdayTreats = pgTable(
  'birthday_treats',
  {
    id: id(),
    studentProfileId: uuid('student_profile_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    year: smallint('year').notNull(),
    couponId: uuid('coupon_id').references(() => coupons.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('birthday_treats_child_year_uq').on(t.studentProfileId, t.year),
    index('birthday_treats_user_idx').on(t.userId),
  ],
);
