import { z } from 'zod';
import { paiseSchema, uuidSchema } from './common';

/**
 * Pricing inputs (Phase 4). Amounts are integer paise, percentages basis points; the admin forms
 * convert from rupees and % first. Times are UTC instants (forms enter IST wall-clock time).
 */
export const scopeKinds = ['all', 'category', 'product', 'sku', 'kit', 'school', 'grade'] as const;

export const scopeInputSchema = z
  .object({
    scope: z.enum(scopeKinds),
    refId: uuidSchema.nullish(),
    grade: z.number().int().min(-2).max(12).nullish(),
  })
  .transform((s) => ({
    scope: s.scope,
    refId: s.scope === 'all' || s.scope === 'grade' ? null : (s.refId ?? null),
    grade: s.scope === 'grade' ? (s.grade ?? null) : null,
  }))
  .refine((s) => s.scope !== 'grade' || s.grade !== null, { message: 'grade_required' })
  .refine((s) => s.scope === 'all' || s.scope === 'grade' || s.refId !== null, {
    message: 'target_required',
  });
export type ScopeInput = z.output<typeof scopeInputSchema>;

const cap = paiseSchema.max(100_000_000).nullish();

export const tierInputSchema = z
  .object({
    startsAt: z.date(),
    endsAt: z.date().nullish(),
    discountType: z.enum(['percent', 'flat']),
    value: z.number().int().positive().max(100_000_000),
    maxDiscountPaise: cap,
    label: z.string().trim().max(60).nullish(),
  })
  .refine((t) => t.discountType !== 'percent' || t.value <= 10_000, {
    message: 'percent_range',
    path: ['value'],
  })
  .refine((t) => !t.endsAt || t.endsAt > t.startsAt, {
    message: 'ends_before_start',
    path: ['endsAt'],
  });
export type TierInput = z.infer<typeof tierInputSchema>;

export const campaignInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullish(),
  priority: z.number().int().min(-1000).max(1000).default(0),
  stackableWithCoupons: z.boolean().default(true),
  combinable: z.boolean().default(false),
  active: z.boolean().default(true),
  tiers: z.array(tierInputSchema).min(1).max(24),
  scopes: z.array(scopeInputSchema).min(1).max(50),
});
export type CampaignInput = z.input<typeof campaignInputSchema>;

export const couponCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/, { message: 'code_chars' })
  .transform((s) => s.toUpperCase());

export const couponInputSchema = z
  .object({
    code: couponCodeSchema,
    description: z.string().trim().max(300).nullish(),
    type: z.enum(['percent', 'flat', 'free_shipping']),
    value: z.number().int().min(0).max(100_000_000).default(0),
    maxDiscountPaise: cap,
    minOrderPaise: paiseSchema.max(100_000_000).default(0),
    startsAt: z.date(),
    endsAt: z.date().nullish(),
    usageLimit: z.number().int().positive().max(10_000_000).nullish(),
    perUserLimit: z.number().int().positive().max(1000).nullish(),
    firstOrderOnly: z.boolean().default(false),
    stackableWithOffers: z.boolean().default(true),
    allowedSchoolIds: z.array(uuidSchema).max(200).nullish(),
    allowedSegments: z.array(z.string().trim().min(1).max(40)).max(20).nullish(),
    active: z.boolean().default(true),
    scopes: z.array(scopeInputSchema).max(50).default([]),
  })
  .refine((c) => c.type !== 'percent' || (c.value > 0 && c.value <= 10_000), {
    message: 'percent_range',
    path: ['value'],
  })
  .refine((c) => c.type !== 'flat' || c.value > 0, { message: 'value_required', path: ['value'] })
  .refine((c) => !c.endsAt || c.endsAt > c.startsAt, {
    message: 'ends_before_start',
    path: ['endsAt'],
  });
export type CouponInput = z.input<typeof couponInputSchema>;

export const shippingRuleInputSchema = z
  .object({
    mode: z.enum(['pickup', 'own_delivery', 'courier']),
    weightFromG: z.number().int().min(0).max(1_000_000).default(0),
    weightToG: z.number().int().positive().max(1_000_000).nullish(),
    feePaise: paiseSchema.max(10_000_000),
    stepG: z.number().int().positive().max(1_000_000).nullish(),
    stepFeePaise: paiseSchema.max(10_000_000).nullish(),
    freeAbovePaise: paiseSchema.max(100_000_000).nullish(),
    priority: z.number().int().min(-1000).max(1000).default(0),
    active: z.boolean().default(true),
  })
  .refine((r) => !r.weightToG || r.weightToG > r.weightFromG, {
    message: 'band_empty',
    path: ['weightToG'],
  })
  .refine((r) => !r.stepG === !r.stepFeePaise, { message: 'step_pair', path: ['stepFeePaise'] });
export type ShippingRuleInput = z.input<typeof shippingRuleInputSchema>;

/** Storefront price check (cart preview, coupon entry). Clients send ids and quantities only. */
export const quoteRequestSchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: z.string().trim().min(1).max(64).optional(),
        skuId: uuidSchema,
        quantity: z.number().int().min(1).max(999),
        deselectedComponentIds: z.array(uuidSchema).max(50).default([]),
      }),
    )
    .min(1)
    .max(100),
  couponCode: z.string().trim().max(40).nullish(),
});
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;
