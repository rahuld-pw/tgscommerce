import { z } from 'zod';
import { emailSchema, paiseSchema, phoneSchema, uuidSchema } from './common';

/** Inputs for purchase orders, write-offs, bulk quotes, wishlists and reviews (D-178 to D-182). */
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const gstin = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => s === '' || GSTIN_RE.test(s), { message: 'invalid_gstin' })
  .transform((s) => s || null);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null);

// ---- Purchase orders (D-178)

export const PO_STATUSES = ['draft', 'sent', 'partly_received', 'received', 'cancelled'] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const poLineSchema = z.object({
  skuId: uuidSchema,
  quantity: z.number().int().min(1).max(100_000),
  unitCostPaise: paiseSchema.max(1_000_000_000).default(0),
});

export const poCreateSchema = z.object({
  locationId: uuidSchema,
  brandId: uuidSchema.nullish(),
  supplierName: z.string().trim().min(2).max(120),
  supplierEmail: z
    .union([emailSchema, z.literal('')])
    .nullish()
    .transform((s) => s || null),
  supplierPhone: optText(20).nullish(),
  supplierGstin: gstin.nullish(),
  expectedOn: z.iso.date().nullish(),
  notes: z.string().trim().max(500).default(''),
  lines: z.array(poLineSchema).min(1).max(300),
});
export type PoCreateInput = z.input<typeof poCreateSchema>;

export const poReceiveSchema = z.object({
  poId: uuidSchema,
  invoiceNo: optText(40).nullish(),
  invoiceDate: z.iso.date().nullish(),
  notes: optText(500).nullish(),
  lines: z
    .array(
      z.object({
        itemId: uuidSchema,
        quantity: z.number().int().min(0).max(100_000),
        unitCostPaise: paiseSchema.max(1_000_000_000).nullish(),
      }),
    )
    .min(1)
    .max(300),
});
export type PoReceiveInput = z.input<typeof poReceiveSchema>;

// ---- Write-offs (D-179)

export const WRITE_OFF_REASONS = ['damaged', 'lost', 'expired', 'obsolete', 'other'] as const;
export type WriteOffReason = (typeof WRITE_OFF_REASONS)[number];

export const writeOffInputSchema = z.object({
  locationId: uuidSchema,
  skuId: uuidSchema,
  quantity: z.number().int().min(1).max(100_000),
  reason: z.enum(WRITE_OFF_REASONS),
  note: z.string().trim().max(300).default(''),
});
export type WriteOffInput = z.input<typeof writeOffInputSchema>;

// ---- Bulk quotes (D-180)

export const BULK_STATUSES = [
  'requested',
  'quoted',
  'accepted',
  'declined',
  'expired',
  'cancelled',
] as const;
export type BulkStatus = (typeof BULK_STATUSES)[number];

export const bulkRequestSchema = z.object({
  institutionName: z.string().trim().min(2).max(120),
  gstin: gstin.nullish(),
  contactName: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  email: z
    .union([emailSchema, z.literal('')])
    .nullish()
    .transform((s) => s || null),
  locationId: uuidSchema.nullish(),
  neededBy: z.iso.date().nullish(),
  message: z.string().trim().max(1000).default(''),
  lines: z
    .array(z.object({ skuId: uuidSchema, quantity: z.number().int().min(1).max(10_000) }))
    .min(1)
    .max(100),
});
export type BulkRequestInput = z.input<typeof bulkRequestSchema>;

export const bulkQuoteSchema = z.object({
  quoteId: uuidSchema,
  locationId: uuidSchema,
  validUntil: z.iso.date(),
  onAccount: z.boolean().default(false),
  adminNote: z.string().trim().max(1000).default(''),
  lines: z
    .array(
      z.object({
        itemId: uuidSchema,
        quantity: z.number().int().min(1).max(10_000),
        unitPricePaise: paiseSchema.max(100_000_000),
      }),
    )
    .min(1)
    .max(100),
});
export type BulkQuoteInput = z.input<typeof bulkQuoteSchema>;

export const institutionAccountSchema = z.object({
  userId: uuidSchema,
  name: z.string().trim().min(2).max(120),
  gstin: gstin.nullish(),
  billingAddress: optText(300).nullish(),
  creditLimitPaise: paiseSchema.max(10_000_000_000),
  creditDays: z.number().int().min(0).max(180),
});
export type InstitutionAccountInput = z.input<typeof institutionAccountSchema>;

export const bulkPaymentSchema = z.object({
  quoteId: uuidSchema,
  amountPaise: z.number().int().min(1).max(10_000_000_000),
  method: z.enum(['bank_transfer', 'cheque', 'upi']),
  reference: z.string().trim().min(2).max(60),
});
export type BulkPaymentInput = z.input<typeof bulkPaymentSchema>;

// ---- Wishlists (D-181)

export const wishlistAddSchema = z.object({
  productId: uuidSchema,
  childId: uuidSchema.nullish(),
});
export type WishlistAddInput = z.input<typeof wishlistAddSchema>;

// ---- Reviews (D-182)

export const reviewInputSchema = z.object({
  productId: uuidSchema,
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).default(''),
  body: z.string().trim().max(2000).default(''),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;

export const reviewModerateSchema = z.object({
  reviewId: uuidSchema,
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(200).nullish(),
});
export type ReviewModerateInput = z.input<typeof reviewModerateSchema>;
