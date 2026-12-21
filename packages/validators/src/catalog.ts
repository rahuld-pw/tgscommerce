import { z } from 'zod';
import { gradeSchema, paiseSchema, pincodeSchema, uuidSchema } from './common';

/** URL slug: lowercase words separated by single hyphens. */
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'invalid_slug' })
  .max(120);

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** GST rate in basis points (0, 5%, 12%, 18%, 28%). */
export const gstRateBpSchema = z
  .number()
  .int()
  .refine((v) => [0, 500, 1200, 1800, 2800].includes(v), { message: 'invalid_gst_rate' });
export const hsnSchema = z
  .string()
  .trim()
  .regex(/^\d{4,8}$/, { message: 'invalid_hsn' });

// ------------------------------------------------------------------ admin inputs

export const categoryInputSchema = z.object({
  id: uuidSchema.optional(),
  parentId: uuidSchema.nullish(),
  name: text(120),
  slug: slugSchema,
  sort: z.number().int().default(0),
  returnWindowDays: z.number().int().min(0).max(60).default(7),
  returnPolicy: z
    .enum(['damaged_or_wrong', 'unused_with_tags', 'none'])
    .default('damaged_or_wrong'),
  active: z.boolean().default(true),
});
export type CategoryInput = z.input<typeof categoryInputSchema>;

export const productInputSchema = z.object({
  id: uuidSchema.optional(),
  name: text(200),
  slug: slugSchema,
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
  description: z.string().trim().max(5000).default(''),
  categoryId: uuidSchema,
  brand: optionalText(120),
  board: optionalText(40),
  subject: optionalText(80),
  language: optionalText(40),
  hsnCode: hsnSchema,
  gstRateBp: gstRateBpSchema,
  openBoxDefault: z.boolean().default(false),
  grades: z.array(gradeSchema).max(15).default([]),
  schoolIds: z.array(uuidSchema).max(200).default([]),
});
export type ProductInput = z.input<typeof productInputSchema>;

const optionsSchema = z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(60));

export const skuInputSchema = z
  .object({
    id: uuidSchema.optional(),
    productId: uuidSchema,
    skuCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-_.]{1,48}$/, { message: 'invalid_sku_code' }),
    title: text(120),
    options: optionsSchema.default({}),
    mrpPaise: paiseSchema,
    pricePaise: paiseSchema,
    hsnCode: hsnSchema.nullish(),
    gstRateBp: gstRateBpSchema.nullish(),
    weightG: z.number().int().min(0).max(100_000).default(0),
    lengthMm: z.number().int().min(0).max(5000).default(0),
    widthMm: z.number().int().min(0).max(5000).default(0),
    heightMm: z.number().int().min(0).max(5000).default(0),
    barcode: optionalText(64),
    sort: z.number().int().default(0),
    active: z.boolean().default(true),
  })
  .refine((s) => s.pricePaise <= s.mrpPaise, { message: 'price_above_mrp', path: ['pricePaise'] });
export type SkuInput = z.input<typeof skuInputSchema>;

export const kitInputSchema = z
  .object({
    productId: uuidSchema.optional(),
    name: text(200),
    slug: slugSchema,
    status: z.enum(['draft', 'active', 'archived']).default('draft'),
    description: z.string().trim().max(5000).default(''),
    categoryId: uuidSchema,
    skuCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-_.]{1,48}$/, { message: 'invalid_sku_code' }),
    hsnCode: hsnSchema,
    gstRateBp: gstRateBpSchema,
    schoolId: uuidSchema.nullish(),
    grade: gradeSchema.nullish(),
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/, { message: 'invalid_academic_year' })
      .nullish(),
    stockMode: z.enum(['virtual', 'preassembled']),
    pricingMode: z.enum(['fixed', 'components_minus_discount']),
    /** Fixed price (fixed mode). */
    fixedPricePaise: paiseSchema.nullish(),
    /** Optional MRP override; defaults to the sum of component MRPs. */
    mrpPaise: paiseSchema.nullish(),
    discount: z
      .object({ type: z.enum(['percent', 'flat']), value: z.number().int().positive() })
      .nullish(),
    components: z
      .array(
        z.object({
          skuId: uuidSchema,
          quantity: z.number().int().min(1).max(100),
          optional: z.boolean().default(false),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((k) => k.pricingMode !== 'fixed' || k.fixedPricePaise != null, {
    message: 'fixed_price_required',
    path: ['fixedPricePaise'],
  })
  .refine((k) => k.pricingMode !== 'components_minus_discount' || k.discount != null, {
    message: 'discount_required',
    path: ['discount'],
  })
  .refine((k) => k.discount?.type !== 'percent' || k.discount.value <= 10_000, {
    message: 'invalid_discount',
    path: ['discount'],
  })
  .refine((k) => new Set(k.components.map((c) => c.skuId)).size === k.components.length, {
    message: 'duplicate_component',
    path: ['components'],
  });
export type KitInput = z.input<typeof kitInputSchema>;

export const schoolInputSchema = z.object({
  id: uuidSchema.optional(),
  name: text(200),
  slug: slugSchema,
  locationId: uuidSchema.nullish(),
  city: text(80),
  board: optionalText(40),
  requiresVerification: z.boolean().default(false),
  active: z.boolean().default(true),
});
export type SchoolInput = z.input<typeof schoolInputSchema>;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'invalid_time' });
export const pickupHoursSchema = z
  .partialRecord(
    z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
    z.array(z.tuple([hhmm, hhmm])).max(4),
  )
  .refine((h) => Object.values(h).every((ranges) => (ranges ?? []).every(([a, b]) => a < b)), {
    message: 'invalid_hours',
  });

export const locationUpdateSchema = z.object({
  name: text(120).optional(),
  addressLine: text(300).optional(),
  phone: optionalText(20),
  gstin: z
    .string()
    .trim()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, { message: 'invalid_gstin' })
    .nullish(),
  legalName: optionalText(200),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  active: z.boolean().optional(),
  pickupEnabled: z.boolean().optional(),
  pickupHours: pickupHoursSchema.optional(),
  localDeliveryEnabled: z.boolean().optional(),
  localDeliveryRadiusKm: z.number().min(0).max(100).nullish(),
  packSlaHours: z.number().int().min(1).max(240).optional(),
});
export type LocationUpdate = z.input<typeof locationUpdateSchema>;

/** A new store, campus or warehouse. An empty code is made from the city and name. */
export const locationCreateSchema = z.object({
  type: z.enum(['school_store', 'central_warehouse']),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/, { message: 'invalid_code' })
    .max(20)
    .optional(),
  name: text(120),
  addressLine: text(300),
  city: text(80),
  state: text(80),
  pincode: pincodeSchema,
  phone: optionalText(20),
  /** School stores only: let shoppers in this city collect orders here. */
  pickupEnabled: z.boolean().default(true),
});
export type LocationCreate = z.input<typeof locationCreateSchema>;

const etaFields = {
  etaMinDays: z.number().int().min(0).max(30),
  etaMaxDays: z.number().int().min(0).max(30),
};
export const serviceAreaInputSchema = z
  .object({
    id: uuidSchema.optional(),
    locationId: uuidSchema,
    mode: z.enum(['pickup', 'own_delivery', 'courier']),
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('pincode'), pincode: pincodeSchema }),
      z.object({ kind: z.literal('city'), city: text(80) }),
      z.object({ kind: z.literal('state'), state: text(80) }),
      z.object({ kind: z.literal('all_india') }),
    ]),
    ...etaFields,
    active: z.boolean().default(true),
  })
  .refine((a) => a.etaMaxDays >= a.etaMinDays, { message: 'invalid_eta', path: ['etaMaxDays'] });
export type ServiceAreaInput = z.input<typeof serviceAreaInputSchema>;

export const radiusInputSchema = z
  .object({ locationId: uuidSchema, radiusKm: z.number().min(0.5).max(50), ...etaFields })
  .refine((a) => a.etaMaxDays >= a.etaMinDays, { message: 'invalid_eta', path: ['etaMaxDays'] });
export type RadiusInput = z.input<typeof radiusInputSchema>;

// ------------------------------------------------------------------ public queries

const intParam = z.coerce.number().int();
export const productListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: slugSchema.optional(),
  school: slugSchema.optional(),
  grade: intParam.min(-2).max(12).optional(),
  minPrice: intParam.min(0).optional(),
  maxPrice: intParam.min(0).optional(),
  mode: z.enum(['pickup', 'delivery']).optional(),
  type: z.enum(['standard', 'kit']).optional(),
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'name', 'newest']).optional(),
  page: intParam.min(1).max(1000).default(1),
  pageSize: intParam.min(1).max(60).default(24),
  pincode: pincodeSchema.optional(),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const availabilityRequestSchema = z.object({
  pincode: pincodeSchema,
  items: z
    .array(
      z.object({
        skuId: uuidSchema,
        quantity: z.number().int().min(1).max(99).default(1),
        deselectedComponentIds: z.array(uuidSchema).max(50).optional(),
      }),
    )
    .min(1)
    .max(100),
});
export type AvailabilityRequest = z.infer<typeof availabilityRequestSchema>;

export const kitQuoteRequestSchema = z.object({
  deselectedComponentIds: z.array(uuidSchema).max(50).default([]),
  pincode: pincodeSchema.optional(),
});

export const locationResolveSchema = z.union([
  z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  z.object({ pincode: pincodeSchema }),
]);
export type LocationResolveInput = z.infer<typeof locationResolveSchema>;

/** Admin: link one product to another on the product page (D-109). */
export const productRelationInputSchema = z.object({
  productId: z.uuid(),
  relatedProductId: z.uuid({ error: 'choose a product' }),
  kind: z.enum(['cross_sell', 'related']),
  /** Also add the reverse link. */
  twoWay: z.boolean().default(false),
});
export type ProductRelationInput = z.input<typeof productRelationInputSchema>;
