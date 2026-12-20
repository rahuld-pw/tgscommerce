import { z } from 'zod';
import { uuidSchema } from './common';

export const marketingThemes = ['brand', 'accent', 'sky', 'emerald', 'rose', 'ink'] as const;
export const popupTriggers = ['load', 'delay', 'scroll', 'exit'] as const;
export const popupFrequencies = ['once', 'daily', 'session', 'always'] as const;
export const popupAudiences = ['all', 'guests', 'customers'] as const;
export const popupPages = ['home', 'shop', 'all'] as const;

/** Links stay on this site: a path starting with one `/` (no `//host`, no scheme). */
export const internalLinkSchema = z
  .string()
  .trim()
  .max(300)
  .regex(/^\/(?!\/)[^\s\\]*$/, { message: 'must be a path on this site, e.g. /c/books' });

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => text(max).nullish();
const windowFields = {
  startsAt: z.date().nullish(),
  endsAt: z.date().nullish(),
};
const windowCheck = (v: { startsAt?: Date | null; endsAt?: Date | null }) =>
  !v.startsAt || !v.endsAt || v.endsAt > v.startsAt;
const windowIssue = { message: 'must end after it starts', path: ['endsAt'] };

export const heroSlideInputSchema = z
  .object({
    id: uuidSchema.nullish(),
    title: text(120),
    subtitle: optText(300),
    badge: optText(40),
    ctaLabel: optText(40),
    link: internalLinkSchema.default('/'),
    imageKey: z.string().max(300).nullish(),
    theme: z.enum(marketingThemes).default('brand'),
    offerCampaignId: uuidSchema.nullish(),
    productId: uuidSchema.nullish(),
    sort: z.number().int().min(0).max(999).default(0),
    active: z.boolean().default(true),
    ...windowFields,
  })
  .refine(windowCheck, windowIssue);
export type HeroSlideInput = z.input<typeof heroSlideInputSchema>;

export const sponsoredProductInputSchema = z
  .object({
    id: uuidSchema.nullish(),
    productId: uuidSchema,
    sponsor: optText(60),
    sort: z.number().int().min(0).max(999).default(0),
    active: z.boolean().default(true),
    ...windowFields,
  })
  .refine(windowCheck, windowIssue);
export type SponsoredProductInput = z.input<typeof sponsoredProductInputSchema>;

export const popupInputSchema = z
  .object({
    id: uuidSchema.nullish(),
    name: text(80),
    title: text(120),
    body: optText(600),
    imageKey: z.string().max(300).nullish(),
    ctaLabel: optText(40),
    link: internalLinkSchema.nullish(),
    couponCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,32}$/, { message: '3–32 letters, digits, - or _' })
      .nullish(),
    productId: uuidSchema.nullish(),
    theme: z.enum(marketingThemes).default('brand'),
    trigger: z.enum(popupTriggers).default('delay'),
    delaySeconds: z.number().int().min(0).max(120).default(4),
    frequency: z.enum(popupFrequencies).default('daily'),
    audience: z.enum(popupAudiences).default('all'),
    pages: z.enum(popupPages).default('home'),
    priority: z.number().int().min(0).max(999).default(0),
    active: z.boolean().default(false),
    ...windowFields,
  })
  .refine(windowCheck, windowIssue)
  .refine((v) => !v.ctaLabel || v.link, {
    message: 'a button needs a link',
    path: ['link'],
  });
export type PopupInput = z.input<typeof popupInputSchema>;
