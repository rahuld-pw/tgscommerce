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
