import { z } from 'zod';
import {
  GRADE_MAX,
  GRADE_MIN,
  gradeSchema,
  paiseSchema,
  pincodeSchema,
  uuidSchema,
} from './common';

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
/** HSN is optional (D-184): blank means none; a value must still be 4–8 digits. */
export const optionalHsnSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  hsnSchema.nullish(),
);

// ------------------------------------------------------------------ catalogue lists (D-123)

/** Admin-managed lists that products and kits are tagged with, in the order filters show them. */
export const CATALOG_TERM_KINDS = [
  'board',
  'stream',
  'subject',
  'medium',
  'publisher',
  'section',
] as const;
export type CatalogTermKind = (typeof CATALOG_TERM_KINDS)[number];

export const catalogTermInputSchema = z.object({
  id: uuidSchema.optional(),
  kind: z.enum(CATALOG_TERM_KINDS),
  name: text(80),
  slug: slugSchema,
  sort: z.number().int().min(-1000).max(1000).default(0),
  active: z.boolean().default(true),
});
export type CatalogTermInput = z.input<typeof catalogTermInputSchema>;

const termIdsSchema = z.array(uuidSchema).max(60).optional();

/** ISBN-10 or ISBN-13; spaces and hyphens are dropped. Empty means none. */
export const isbnSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
  .refine((v) => v === '' || /^(\d{9}[\dX]|\d{13})$/.test(v), { message: 'invalid_isbn' })
  .transform((v) => (v === '' ? null : v))
  .nullish();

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
  /**
   * The brand (D-177). From the form: an id, or null for none. Left out (CSV import), the
   * `brand` text picks the brand by name, adding it when there is none.
   */
  brandId: uuidSchema.nullish(),
  board: optionalText(40),
  subject: optionalText(80),
  language: optionalText(40),
  author: optionalText(160),
  isbn: isbnSchema,
  edition: optionalText(60),
  /**
   * Board, stream, subject, medium, publisher and section tags (D-123). When given, they replace
   * the product's tags and the board / subject / language text is derived from them; when left
   * out (CSV import), that text is matched to tags instead.
   */
  termIds: termIdsSchema,
  hsnCode: optionalHsnSchema,
  gstRateBp: gstRateBpSchema,
  openBoxDefault: z.boolean().default(false),
  /**
   * Own brand, offered as an add-on at checkout, takes a name for labels (D-130). Optional so a
   * CSV import (no such columns) leaves them as they are.
   */
  privateLabel: z.boolean().optional(),
  checkoutAddon: z.boolean().optional(),
  /** D-204: sold only inside kits (hidden from listings, refused in the cart on its own). */
  kitOnly: z.boolean().optional(),
  personalised: z.boolean().optional(),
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
    hsnCode: optionalHsnSchema,
    gstRateBp: gstRateBpSchema.nullish(),
    weightG: z.number().int().min(0).max(100_000).default(0),
    lengthMm: z.number().int().min(0).max(5000).default(0),
    widthMm: z.number().int().min(0).max(5000).default(0),
    heightMm: z.number().int().min(0).max(5000).default(0),
    barcode: optionalText(64),
    /** Days to restock when sold out; null = no back-orders (D-160). Left out = unchanged. */
    backorderDays: z.number().int().min(1).max(120).nullish(),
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
    hsnCode: optionalHsnSchema,
    gstRateBp: gstRateBpSchema,
    schoolId: uuidSchema.nullish(),
    /** Every school the kit is for (D-185); `schoolId` is the main one. Left out (CSV), it is
     * just `schoolId`. */
    schoolIds: z.array(uuidSchema).max(200).optional(),
    grade: gradeSchema.nullish(),
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/, { message: 'invalid_academic_year' })
      .nullish(),
    /** virtual: built from component stock; preassembled: built in advance from components;
     * packed: bought ready-made, own stock, no components (D-124). */
    stockMode: z.enum(['virtual', 'preassembled', 'packed']),
    /** What a packed kit holds, one line each, shown on the kit page. */
    contents: z.array(text(160)).max(100).default([]),
    termIds: termIdsSchema,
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
      .max(100)
      .default([]),
  })
  .refine((k) => k.stockMode === 'packed' || k.components.length > 0, {
    message: 'components_required',
    path: ['components'],
  })
  .refine((k) => k.stockMode !== 'packed' || k.components.length === 0, {
    message: 'packed_kit_has_no_components',
    path: ['components'],
  })
  .refine((k) => k.stockMode !== 'packed' || k.pricingMode === 'fixed', {
    message: 'packed_kit_fixed_price',
    path: ['pricingMode'],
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
  /** School partnership (D-132): share of the school's net sales, basis points (500 = 5%). */
  partnerShareBp: z.number().int().min(0).max(3000).optional(),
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
  /** The pickup address nickname in the courier account (Shiprocket "pickup location"). */
  courierPickupRef: optionalText(100),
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
/** Instant search (D-187). */
export const searchSuggestQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  pincode: pincodeSchema.optional(),
});

export const productListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: slugSchema.optional(),
  school: slugSchema.optional(),
  grade: intParam.min(GRADE_MIN).max(GRADE_MAX).optional(),
  board: slugSchema.optional(),
  stream: slugSchema.optional(),
  subject: slugSchema.optional(),
  medium: slugSchema.optional(),
  publisher: slugSchema.optional(),
  section: slugSchema.optional(),
  minPrice: intParam.min(0).optional(),
  maxPrice: intParam.min(0).optional(),
  mode: z.enum(['pickup', 'delivery']).optional(),
  type: z.enum(['standard', 'kit']).optional(),
  /** `own=1`: own-brand products only (D-130). */
  own: z.enum(['1']).optional(),
  /** A brand's slug (D-177). */
  brand: z
    .string()
    .regex(/^[a-z0-9-]{1,80}$/)
    .optional(),
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'name', 'newest', 'rating']).optional(),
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

/** A brand with its logo and maker details (D-177). Supplier details are staff-only. */
export const brandInputSchema = z.object({
  id: uuidSchema.optional(),
  name: text(120),
  slug: slugSchema,
  description: z.string().trim().max(2000).default(''),
  website: z
    .string()
    .trim()
    .max(300)
    .regex(/^https?:\/\/[^\s]+$/, { message: 'invalid_url' })
    .nullish()
    .or(z.literal('').transform(() => null)),
  manufacturerName: optionalText(200),
  manufacturerAddress: optionalText(500),
  countryOfOrigin: optionalText(60),
  active: z.boolean().default(true),
  supplier: z
    .object({
      supplierName: optionalText(200),
      contactName: optionalText(120),
      phone: z
        .string()
        .trim()
        .regex(/^\+?[0-9 -]{6,20}$/, { message: 'invalid_phone' })
        .nullish()
        .or(z.literal('').transform(() => null)),
      email: z
        .email()
        .max(200)
        .nullish()
        .or(z.literal('').transform(() => null)),
      gstin: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, { message: 'invalid_gstin' })
        .nullish()
        .or(z.literal('').transform(() => null)),
      address: optionalText(500),
      leadTimeDays: z.number().int().min(0).max(365).nullish(),
      notes: z.string().trim().max(2000).default(''),
    })
    .optional(),
});
export type BrandInput = z.input<typeof brandInputSchema>;
