import { z } from 'zod';

/**
 * Response shapes of the public REST API (v1). They document the API (OpenAPI) and drive the
 * generated client; apps/web asserts at compile time that core's types match them.
 */

export const errorResponseSchema = z
  .object({ error: z.object({ code: z.string(), message: z.string() }) })
  .meta({ id: 'Error' });

export const pincodeInfoSchema = z
  .object({
    pincode: z.string(),
    city: z.string(),
    district: z.string(),
    state: z.string(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
  })
  .meta({ id: 'PincodeInfo' });

export const resolvedLocationSchema = pincodeInfoSchema
  .extend({ source: z.enum(['geolocation', 'pincode', 'address', 'nearest']) })
  .meta({ id: 'ResolvedLocation' });

export const pickupOptionSchema = z
  .object({
    locationId: z.string(),
    code: z.string(),
    name: z.string(),
    schoolName: z.string().nullable(),
    available: z.number().int(),
    ready: z.object({ when: z.enum(['today', 'tomorrow', 'later']), date: z.string() }),
  })
  .meta({ id: 'PickupOption' });

export const deliveryOptionSchema = z
  .object({
    locationId: z.string(),
    code: z.string(),
    name: z.string(),
    locationType: z.enum(['central_warehouse', 'school_store']),
    mode: z.enum(['own_delivery', 'courier']),
    etaMinDays: z.number().int(),
    etaMaxDays: z.number().int(),
    available: z.number().int(),
  })
  .meta({ id: 'DeliveryOption' });

export const itemAvailabilitySchema = z
  .object({
    skuId: z.string(),
    quantity: z.number().int(),
    serviceable: z.boolean(),
    pickupLocations: z.array(pickupOptionSchema),
    deliveryOptions: z.array(deliveryOptionSchema),
    bestDelivery: deliveryOptionSchema.nullable(),
    maxQuantity: z.number().int(),
    reason: z
      .enum([
        'unknown_pincode',
        'not_serviceable',
        'out_of_stock',
        'inactive',
        'invalid_configuration',
      ])
      .optional(),
  })
  .meta({ id: 'ItemAvailability' });

export const availabilityResultSchema = z
  .object({
    pincode: z.string(),
    known: z.boolean(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    items: z.array(itemAvailabilitySchema),
  })
  .meta({ id: 'AvailabilityResult' });

export const availabilityBadgeSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('pickup'),
      when: z.enum(['today', 'tomorrow', 'later']),
      date: z.string(),
      locationName: z.string(),
    }),
    z.object({
      kind: z.literal('delivery'),
      etaMinDays: z.number().int(),
      etaMaxDays: z.number().int(),
    }),
  ])
  .meta({ id: 'AvailabilityBadge' });

type CategoryNodeShape = {
  id: string;
  name: string;
  slug: string;
  path: string;
  parentId: string | null;
  children: CategoryNodeShape[];
};
export const categoryNodeSchema: z.ZodType<CategoryNodeShape> = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    path: z.string(),
    parentId: z.string().nullable(),
    get children() {
      return z.array(categoryNodeSchema);
    },
  })
  .meta({ id: 'CategoryNode' });

export const offerBadgeSchema = z
  .object({
    /** Price after the live offer (GST-inclusive paise). */
    pricePaise: z.number().int(),
    label: z.string().nullable(),
    /** When the current tier ends (ISO), for a countdown; null = open-ended. */
    endsAt: z.string().nullable(),
    campaignId: z.string(),
  })
  .meta({ id: 'OfferBadge' });

export const productCardSchema = z
  .object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    type: z.enum(['standard', 'kit']),
    categoryName: z.string(),
    imageKey: z.string().nullable(),
    pricePaise: z.number().int(),
    mrpPaise: z.number().int(),
    variantCount: z.number().int(),
    badge: availabilityBadgeSchema.nullable(),
    offer: offerBadgeSchema.nullable(),
  })
  .meta({ id: 'ProductCard' });

export const productListResponseSchema = z
  .object({
    items: z.array(productCardSchema),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
    locationFiltered: z.boolean(),
    pincode: z.string().nullable(),
  })
  .meta({ id: 'ProductList' });

const ref = z.object({ id: z.string(), name: z.string(), slug: z.string() });

export const skuViewSchema = z
  .object({
    id: z.string(),
    skuCode: z.string(),
    title: z.string(),
    options: z.record(z.string(), z.string()),
    pricePaise: z.number().int(),
    mrpPaise: z.number().int(),
    offer: offerBadgeSchema.nullable(),
  })
  .meta({ id: 'Sku' });

export const productDetailSchema = z
  .object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    type: z.enum(['standard', 'kit']),
    description: z.string(),
    brand: z.string().nullable(),
    board: z.string().nullable(),
    subject: z.string().nullable(),
    language: z.string().nullable(),
    category: ref,
    images: z.array(z.object({ key: z.string(), alt: z.string() })),
    skus: z.array(skuViewSchema),
    grades: z.array(z.number().int()),
    schools: z.array(ref),
    optionAxes: z.record(z.string(), z.array(z.string())),
  })
  .meta({ id: 'ProductDetail' });

export const productResponseSchema = z
  .object({
    product: productDetailSchema,
    availability: availabilityResultSchema.nullable(),
    pincode: z.string().nullable(),
  })
  .meta({ id: 'ProductResponse' });

export const kitDetailSchema = productDetailSchema
  .extend({
    kit: z.object({
      skuId: z.string(),
      stockMode: z.enum(['virtual', 'preassembled']),
      pricingMode: z.enum(['fixed', 'components_minus_discount']),
      school: ref.nullable(),
      grade: z.number().int().nullable(),
      academicYear: z.string().nullable(),
      components: z.array(
        z.object({
          componentSkuId: z.string(),
          productSlug: z.string(),
          productName: z.string(),
          skuTitle: z.string(),
          quantity: z.number().int(),
          optional: z.boolean(),
          unitPricePaise: z.number().int(),
          unitMrpPaise: z.number().int(),
        }),
      ),
    }),
  })
  .meta({ id: 'KitDetail' });

export const kitResponseSchema = z
  .object({
    kit: kitDetailSchema,
    availability: availabilityResultSchema.nullable(),
    pincode: z.string().nullable(),
  })
  .meta({ id: 'KitResponse' });

export const kitQuoteSchema = z
  .object({
    pricePaise: z.number().int(),
    mrpPaise: z.number().int(),
    selectedComponentsPaise: z.number().int(),
    deselectionCreditPaise: z.number().int(),
    selectedComponentIds: z.array(z.string()),
    availability: availabilityResultSchema.nullable(),
    offer: offerBadgeSchema.nullable(),
  })
  .meta({ id: 'KitQuote' });

export const kitQuoteResponseSchema = z
  .object({ quote: kitQuoteSchema, pincode: z.string().nullable() })
  .meta({ id: 'KitQuoteResponse' });

export const schoolSummarySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    city: z.string(),
    board: z.string().nullable(),
  })
  .meta({ id: 'School' });

export const schoolPageResponseSchema = z
  .object({
    school: schoolSummarySchema,
    grades: z.array(z.number().int()),
    grade: z.number().int().nullable(),
    kits: z.array(productCardSchema),
    booklist: z.array(productCardSchema),
    pincode: z.string().nullable(),
  })
  .meta({ id: 'SchoolPage' });

// ---------------------------------------------------------------- pricing (Phase 4)

const int = z.number().int();

export const couponProblemSchema = z
  .object({
    code: z.enum([
      'not_found',
      'inactive',
      'not_started',
      'expired',
      'usage_limit_reached',
      'login_required',
      'per_user_limit_reached',
      'first_order_only',
      'school_not_eligible',
      'segment_not_eligible',
      'not_applicable',
      'min_order',
      'not_combinable',
    ]),
    /** Customer-facing message (English). */
    message: z.string(),
    minOrderPaise: int.nullable(),
    startsAt: z.string().nullable(),
  })
  .meta({ id: 'CouponProblem' });

export const cartQuoteSchema = z
  .object({
    lines: z.array(
      z.object({
        lineId: z.string(),
        skuId: z.string(),
        skuCode: z.string(),
        title: z.string(),
        productName: z.string(),
        deselectedComponentIds: z.array(z.string()),
        quantity: int,
        unitPricePaise: int,
        unitMrpPaise: int,
        mrpPaise: int,
        grossPaise: int,
        offerDiscountPaise: int,
        couponDiscountPaise: int,
        netPaise: int,
        gstRateBp: int,
        offer: z.object({ label: z.string().nullable(), endsAt: z.string().nullable() }).nullable(),
      }),
    ),
    coupon: z
      .object({
        code: z.string(),
        type: z.enum(['percent', 'flat', 'free_shipping']),
        discountPaise: int,
        shippingDiscountPaise: int,
        replacedOffer: z.boolean(),
      })
      .nullable(),
    couponProblem: couponProblemSchema.nullable(),
    totals: z.object({
      mrpPaise: int,
      subtotalPaise: int,
      offerDiscountPaise: int,
      couponDiscountPaise: int,
      merchandisePaise: int,
      shippingFeePaise: int,
      shippingDiscountPaise: int,
      shippingPaise: int,
      totalPaise: int,
      savingsPaise: int,
      taxablePaise: int,
      cgstPaise: int,
      sgstPaise: int,
      igstPaise: int,
    }),
    pricedAt: z.string(),
  })
  .meta({ id: 'CartQuote' });

export const cartQuoteResponseSchema = z
  .object({ quote: cartQuoteSchema })
  .meta({ id: 'CartQuoteResponse' });
