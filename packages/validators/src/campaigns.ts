import { z } from 'zod';
import { gradeSchema } from './common';
import { internalLinkSchema } from './marketing';

/** Campaigns to groups of customers (D-189). */
export const CAMPAIGN_CHANNELS = ['push', 'whatsapp', 'email', 'sms'] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const campaignSegmentSchema = z.object({
  schoolId: z.uuid().nullish(),
  /** A child's class (from children profiles). */
  grade: gradeSchema.nullish(),
  /** City of the default delivery address, or of the child's school. */
  city: z.string().trim().max(80).nullish(),
  /** Placed an order on or after this IST date. */
  orderedSince: isoDate.nullish(),
  /** Placed no order on or after this IST date (e.g. not bought this year's list). */
  notOrderedSince: isoDate.nullish(),
  hasChildren: z.boolean().nullish(),
});
export type CampaignSegment = z.infer<typeof campaignSegmentSchema>;

export const messageCampaignInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(500),
  path: internalLinkSchema.default('/'),
  channels: z.array(z.enum(CAMPAIGN_CHANNELS)).min(1, 'choose at least one channel'),
  segment: campaignSegmentSchema,
});
export type MessageCampaignInput = z.infer<typeof messageCampaignInputSchema>;

// ---------------------------------------------------------------- school season (D-191)

export const schoolSeasonSchema = z.object({
  enabled: z.boolean(),
  name: z.string().trim().min(1).max(60),
  /** The day schools reopen (IST date): the countdown ends here. */
  startsOn: isoDate,
  /** Orders placed on or after this IST date count as "ordered this season". */
  ordersFrom: isoDate,
  message: z.string().trim().max(160).default(''),
  path: internalLinkSchema.default('/booklists'),
});
export type SchoolSeason = z.infer<typeof schoolSeasonSchema>;

export const seasonViewSchema = z
  .object({
    name: z.string(),
    message: z.string(),
    path: z.string(),
    startsOn: z.string(),
    daysLeft: z.number().int(),
  })
  .meta({ id: 'SeasonView' });

// ---------------------------------------------------------------- shopping funnel (D-192)

export const FUNNEL_STEP_VALUES = ['visit', 'product', 'cart', 'checkout', 'paid'] as const;

export const funnelEventInputSchema = z
  .object({
    sessionId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    step: z.enum(FUNNEL_STEP_VALUES),
    /** Sent by the mobile app; the web derives phone/tablet/desktop from the user agent. */
    app: z.boolean().optional(),
  })
  .meta({ id: 'FunnelEventInput' });
