import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, timestamps, tstz } from './_helpers';
import { products } from './catalog';
import { profiles } from './identity';
import { offerCampaigns } from './pricing';

/** Colour themes a slide or pop-up can use (CSS gradients in the web app). */
export const MARKETING_THEMES = ['brand', 'accent', 'sky', 'emerald', 'rose', 'ink'] as const;
const themeCheck = (col: unknown) =>
  sql`${col} in ('brand', 'accent', 'sky', 'emerald', 'rose', 'ink')`;

/**
 * Home-page hero slider. A slide may promote an offer campaign (its live tier label and end
 * date are shown) and/or a sponsored product. `[starts_at, ends_at)` in UTC; admins enter IST.
 */
export const heroSlides = pgTable(
  'hero_slides',
  {
    id: id(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    badge: text('badge'),
    ctaLabel: text('cta_label'),
    /** Internal path (starts with `/`) the slide links to. */
    link: text('link').notNull().default('/'),
    imageKey: text('image_key'),
    theme: text('theme').notNull().default('brand'),
    offerCampaignId: uuid('offer_campaign_id').references(() => offerCampaigns.id, {
      onDelete: 'set null',
    }),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    sort: integer('sort').notNull().default(0),
    active: boolean('active').notNull().default(true),
    startsAt: tstz('starts_at'),
    endsAt: tstz('ends_at'),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('hero_slides_sort_idx').on(t.active, t.sort),
    check('hero_slides_theme', themeCheck(t.theme)),
    check('hero_slides_link', sql`${t.link} like '/%' and ${t.link} not like '//%'`),
    check(
      'hero_slides_window',
      sql`${t.endsAt} is null or ${t.startsAt} is null or ${t.endsAt} > ${t.startsAt}`,
    ),
  ],
);

/** Products paid or chosen to be featured, labelled "Sponsored" in the hero section. */
export const sponsoredProducts = pgTable(
  'sponsored_products',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    /** Optional brand / sponsor name shown next to the label. */
    sponsor: text('sponsor'),
    sort: integer('sort').notNull().default(0),
    active: boolean('active').notNull().default(true),
    startsAt: tstz('starts_at'),
    endsAt: tstz('ends_at'),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('sponsored_products_sort_idx').on(t.active, t.sort),
    check(
      'sponsored_products_window',
      sql`${t.endsAt} is null or ${t.startsAt} is null or ${t.endsAt} > ${t.startsAt}`,
    ),
  ],
);

export const POPUP_TRIGGERS = ['load', 'delay', 'scroll', 'exit'] as const;
export const POPUP_FREQUENCIES = ['once', 'daily', 'session', 'always'] as const;
export const POPUP_AUDIENCES = ['all', 'guests', 'customers'] as const;
export const POPUP_PAGES = ['home', 'shop', 'all'] as const;

/**
 * Marketing pop-ups. The server picks which ones may show (window, audience, page); the
 * browser applies the trigger and the frequency cap (localStorage / sessionStorage).
 */
export const marketingPopups = pgTable(
  'marketing_popups',
  {
    id: id(),
    /** Internal name, for the admin list. */
    name: text('name').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    imageKey: text('image_key'),
    ctaLabel: text('cta_label'),
    link: text('link'),
    /** Shown with a copy button; checked at checkout like any coupon. */
    couponCode: text('coupon_code'),
    /** Sponsored product shown as a card in the pop-up. */
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    theme: text('theme').notNull().default('brand'),
    trigger: text('trigger').notNull().default('delay'),
    delaySeconds: integer('delay_seconds').notNull().default(4),
    frequency: text('frequency').notNull().default('daily'),
    audience: text('audience').notNull().default('all'),
    pages: text('pages').notNull().default('home'),
    priority: integer('priority').notNull().default(0),
    active: boolean('active').notNull().default(false),
    startsAt: tstz('starts_at'),
    endsAt: tstz('ends_at'),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('marketing_popups_active_idx').on(t.active, t.priority),
    check('marketing_popups_theme', themeCheck(t.theme)),
    check('marketing_popups_trigger', sql`${t.trigger} in ('load', 'delay', 'scroll', 'exit')`),
    check(
      'marketing_popups_frequency',
      sql`${t.frequency} in ('once', 'daily', 'session', 'always')`,
    ),
    check('marketing_popups_audience', sql`${t.audience} in ('all', 'guests', 'customers')`),
    check('marketing_popups_pages', sql`${t.pages} in ('home', 'shop', 'all')`),
    check('marketing_popups_delay', sql`${t.delaySeconds} between 0 and 120`),
    check(
      'marketing_popups_link',
      sql`${t.link} is null or (${t.link} like '/%' and ${t.link} not like '//%')`,
    ),
    check(
      'marketing_popups_window',
      sql`${t.endsAt} is null or ${t.startsAt} is null or ${t.endsAt} > ${t.startsAt}`,
    ),
  ],
);

/**
 * Campaigns to groups of customers (D-189). Admins pick a group (school, class, city, ordered or
 * not since a date), write the message and send now or at a set time. Only customers who agreed
 * to marketing get it; every send goes through the outbox (`enqueueNotices`).
 */
export const campaigns = pgTable(
  'campaigns',
  {
    id: id(),
    name: text('name').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    /** Site path the message links to. */
    path: text('path').notNull().default('/'),
    channels: text('channels').array().notNull(),
    /** CampaignSegment: schoolId, grade, city, orderedSince, notOrderedSince, hasChildren. */
    segment: jsonb('segment').notNull().default({}),
    status: text('status').notNull().default('draft'),
    scheduledAt: tstz('scheduled_at'),
    sentAt: tstz('sent_at'),
    recipients: integer('recipients').notNull().default(0),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('campaigns_due_idx')
      .on(t.scheduledAt)
      .where(sql`${t.status} = 'scheduled'`),
    check(
      'campaigns_status',
      sql`${t.status} in ('draft', 'scheduled', 'sending', 'sent', 'cancelled')`,
    ),
  ],
);

/** Who a campaign went to: one row per customer, so a resend never messages anyone twice. */
export const campaignRecipients = pgTable(
  'campaign_recipients',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.userId] })],
);
