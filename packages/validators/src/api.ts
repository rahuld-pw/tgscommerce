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
    /** Not enough here now: a back-order, `ready` is the expected date (D-160). */
    backorder: z.boolean().optional(),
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
    /** Not enough here now: a back-order, ETAs include the restock time (D-160). */
    backorder: z.boolean().optional(),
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
    /** Restock lead time when the item can be back-ordered (D-160). */
    backorderDays: z.number().int().nullable(),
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
    /** The one SKU of a product without variants (add straight from a listing); else null. */
    quickAddSkuId: z.string().nullable(),
    /** Own brand / private label (D-130). */
    ownBrand: z.boolean(),
    badge: availabilityBadgeSchema.nullable(),
    offer: offerBadgeSchema.nullable(),
  })
  .meta({ id: 'ProductCard' });

/** Rows under a product: admin picks first, then automatic ones (D-109). */
export const productRecommendationsSchema = z
  .object({
    crossSell: z.array(productCardSchema),
    related: z.array(productCardSchema),
    similar: z.array(productCardSchema),
  })
  .meta({ id: 'ProductRecommendations' });

export const productRecommendationsResponseSchema = z
  .object({ recommendations: productRecommendationsSchema, pincode: z.string().nullable() })
  .meta({ id: 'ProductRecommendationsResponse' });

export const productListResponseSchema = z
  .object({
    items: z.array(productCardSchema),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
    locationFiltered: z.boolean(),
    /** How a search was read (D-176). */
    searchNote: z
      .object({
        corrected: z.string().nullable(),
        grade: z.number().int().nullable(),
        loose: z.boolean(),
      })
      .nullish(),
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

const termKind = z.enum(['board', 'stream', 'subject', 'medium', 'publisher', 'section']);

/** A board / stream / subject / medium / publisher / section tag (D-123). */
export const catalogTermRefSchema = z
  .object({ kind: termKind, name: z.string(), slug: z.string() })
  .meta({ id: 'CatalogTermRef' });

/** Listing filter values: terms in use by active products, per kind, in display order. */
export const catalogFiltersResponseSchema = z
  .object({
    facets: z.array(
      z.object({
        kind: termKind,
        terms: z.array(z.object({ name: z.string(), slug: z.string(), count: z.number().int() })),
      }),
    ),
  })
  .meta({ id: 'CatalogFilters' });

/** A brand as shoppers see it (D-177): no supplier details. */
export const brandPublicSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    description: z.string(),
    logoKey: z.string().nullable(),
    website: z.string().nullable(),
    manufacturerName: z.string().nullable(),
    manufacturerAddress: z.string().nullable(),
    countryOfOrigin: z.string().nullable(),
  })
  .meta({ id: 'Brand' });

export const productDetailSchema = z
  .object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    type: z.enum(['standard', 'kit']),
    description: z.string(),
    brand: z.string().nullable(),
    brandInfo: brandPublicSchema.nullable(),
    rating: z.object({ average: z.number(), count: z.number().int() }).nullable(),
    board: z.string().nullable(),
    subject: z.string().nullable(),
    language: z.string().nullable(),
    author: z.string().nullable(),
    isbn: z.string().nullable(),
    edition: z.string().nullable(),
    terms: z.array(catalogTermRefSchema),
    category: ref,
    images: z.array(z.object({ key: z.string(), alt: z.string() })),
    skus: z.array(skuViewSchema),
    grades: z.array(z.number().int()),
    schools: z.array(ref),
    optionAxes: z.record(z.string(), z.array(z.string())),
    /** D-204: sold only inside kits; list `inKits` instead of a buy box. */
    kitOnly: z.boolean(),
    inKits: z.array(z.object({ name: z.string(), slug: z.string() })),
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
      stockMode: z.enum(['virtual', 'preassembled', 'packed']),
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
      /** What a packed kit holds (packed kits have no components). */
      contents: z.array(z.string()),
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

// ---------------------------------------------------------------- cart, checkout, orders

const serviceMode = z.enum(['pickup', 'own_delivery', 'courier']);

export const cartLineSchema = z
  .object({
    id: z.string(),
    skuId: z.string(),
    skuCode: z.string(),
    productName: z.string(),
    productSlug: z.string(),
    title: z.string(),
    imageUrl: z.string().nullable(),
    isKit: z.boolean(),
    quantity: int,
    fulfilment: z.enum(['pickup', 'delivery']),
    pickupLocationId: z.string().nullable(),
    deselectedComponentIds: z.array(z.string()),
    openBox: z.boolean().nullable(),
    /** Takes a name for labels (D-130); `personalisation` is the text the shopper gave. */
    personalised: z.boolean(),
    personalisation: z.string().nullable(),
    unitPricePaise: int.nullable(),
    unitMrpPaise: int.nullable(),
    offerLabel: z.string().nullable(),
    priceChange: z.object({ fromPaise: int, toPaise: int }).nullable(),
    problem: z
      .enum([
        'inactive',
        'choose_location',
        'unknown_pincode',
        'pickup_unavailable',
        'not_deliverable',
        'out_of_stock',
        'invalid_configuration',
      ])
      .nullable(),
    problemMessage: z.string().nullable(),
    maxQuantity: int.nullable(),
    /** Stores that can hand this line over (choose one for pickup). */
    pickupOptions: z.array(
      z.object({ locationId: z.string(), name: z.string(), readyDate: z.string() }),
    ),
    /** Fastest delivery for one unit, if any. */
    delivery: z
      .object({ mode: z.enum(['own_delivery', 'courier']), etaMinDays: int, etaMaxDays: int })
      .nullable(),
  })
  .meta({ id: 'CartLine' });

export const planShipmentSchema = z
  .object({
    key: z.string(),
    mode: serviceMode,
    locationId: z.string(),
    locationName: z.string(),
    etaMinDays: int,
    etaMaxDays: int,
    awaitingTransfer: z.boolean(),
    openBox: z.boolean(),
    readyDate: z.string().nullable(),
    /** The back-ordered part: sent when stock arrives, no delivery fee (D-160). */
    backorder: z.boolean().optional(),
  })
  .meta({ id: 'PlannedShipment' });

export const pickupStoreSchema = z
  .object({
    locationId: z.string(),
    name: z.string(),
    addressLine: z.string(),
    city: z.string(),
    pincode: z.string(),
    phone: z.string().nullable(),
  })
  .meta({ id: 'PickupStore' });

export const siteBrandResponseSchema = z
  .object({
    shopName: z.string(),
    showName: z.boolean(),
    /** Absolute URL of the uploaded logo, or null for the default mark. */
    logoUrl: z.string().nullable(),
  })
  .meta({ id: 'SiteBrand' });

export const classLevelsResponseSchema = z
  .object({
    levels: z.array(z.object({ grade: z.number().int(), label: z.string(), active: z.boolean() })),
  })
  .meta({ id: 'ClassLevels' });

export const searchSuggestionsSchema = z
  .object({
    query: z.string(),
    products: z.array(productCardSchema.extend({ imageUrl: z.string().nullable() })),
    categories: z.array(z.object({ name: z.string(), slug: z.string() })),
    schools: z.array(z.object({ name: z.string(), slug: z.string(), city: z.string() })),
    popular: z.array(z.string()),
  })
  .meta({ id: 'SearchSuggestions' });

export const nearbyPickupStoreSchema = pickupStoreSchema
  .extend({ schoolName: z.string().nullable() })
  .meta({ id: 'NearbyPickupStore' });

export const pickupStoresResponseSchema = z.object({
  pincode: z.string(),
  stores: z.array(nearbyPickupStoreSchema),
});

export const cartSwitchOptionSchema = z
  .object({ lines: int, shippingPaise: int })
  .meta({ id: 'CartSwitchOption' });

export const cartSchema = z
  .object({
    id: z.string().nullable(),
    pincode: z.string().nullable(),
    city: z.string().nullable(),
    shipTogether: z.boolean(),
    couponCode: z.string().nullable(),
    lines: z.array(cartLineSchema),
    itemCount: int,
    shipments: z.array(planShipmentSchema),
    /** Address and phone of each store a pickup shipment is collected from. */
    pickupStores: z.array(pickupStoreSchema),
    quote: cartQuoteSchema.nullable(),
    ready: z.boolean(),
    /** The other way to get the cart (D-125): lines that would move and the delivery fees after. */
    switchOptions: z.object({
      toDelivery: cartSwitchOptionSchema.nullable(),
      toPickup: cartSwitchOptionSchema.nullable(),
    }),
    /** Nearest paid delivery's distance from free delivery (D-153). */
    freeDelivery: z
      .object({
        thresholdPaise: z.number().int(),
        merchandisePaise: z.number().int(),
        remainingPaise: z.number().int(),
        feePaise: z.number().int(),
      })
      .nullable(),
  })
  .meta({ id: 'Cart' });

export const cartResponseSchema = z
  .object({
    cart: cartSchema,
    /** Guest carts only: send it back as X-Cart-Token on later requests (and at login). */
    cartToken: z.string().nullable(),
  })
  .meta({ id: 'CartResponse' });

export const cartQuantitiesResponseSchema = z
  .object({
    /** Units in the cart per SKU id (all lines of a SKU added together). */
    quantities: z.record(z.string(), z.number().int()),
    cartToken: z.string().nullable(),
  })
  .meta({ id: 'CartQuantitiesResponse' });

export const checkoutStateSchema = z
  .object({
    sessionId: z.string(),
    status: z.enum(['open', 'payment_pending', 'paid', 'expired', 'failed']),
    totalPaise: int,
    creditPaise: int.meta({ description: 'Paid with a gift card or credit note (D-158).' }),
    expiresAt: z.string(),
    paymentMode: z.enum(['prepaid', 'cod', 'pay_at_store']),
    payment: z
      .object({
        provider: z.string(),
        keyId: z.string(),
        providerOrderId: z.string(),
        amountPaise: int,
      })
      .nullable(),
    orderId: z.string().nullable(),
    orderNo: z.string().nullable(),
  })
  .meta({ id: 'CheckoutState' });

export const creditCheckSchema = z
  .object({
    kind: z.enum(['gift_card', 'credit_note']),
    last4: z.string(),
    balancePaise: int,
    expiresAt: z.string().nullable(),
    schoolName: z.string().nullable(),
  })
  .meta({ id: 'CreditCheck' });

export const paymentResultSchema = z
  .object({
    outcome: z.enum(['placed', 'already_paid', 'refunded']),
    sessionId: z.string(),
    orderId: z.string().nullable(),
    orderNo: z.string().nullable(),
  })
  .meta({ id: 'PaymentResult' });

export const shipmentStatusSchema = z.enum([
  'awaiting_transfer',
  'awaiting_stock',
  'confirmed',
  'packing',
  'ready_for_pickup',
  'ready_to_ship',
  'awb_assigned',
  'picked_up_by_courier',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'rescheduled',
  'rejected_at_door',
  'ndr',
  'rto_initiated',
  'rto_delivered',
  'expired',
  'cancelled',
]);
const shipmentStatus = shipmentStatusSchema;
const orderStatus = z.enum([
  'placed',
  'confirmed',
  'partially_shipped',
  'shipped',
  'partially_delivered',
  'delivered',
  'cancelled',
  'returned',
]);

export const orderSummarySchema = z
  .object({
    id: z.string(),
    orderNo: z.string(),
    placedAt: z.string(),
    status: orderStatus,
    totalPaise: int,
    itemCount: int,
    shipments: z.array(z.object({ mode: serviceMode, status: shipmentStatus })),
  })
  .meta({ id: 'OrderSummary' });

export const orderListResponseSchema = z
  .object({ orders: z.array(orderSummarySchema) })
  .meta({ id: 'OrderList' });

export const orderDetailSchema = orderSummarySchema
  .extend({
    subtotalMrpPaise: int,
    subtotalPaise: int,
    offerDiscountPaise: int,
    couponDiscountPaise: int,
    shippingPaise: int,
    taxPaise: int,
    paymentMode: z.enum(['prepaid', 'cod', 'pay_at_store', 'on_account']),
    paymentStatus: z.string().nullable(),
    couponCode: z.string().nullable(),
    creditPaise: int.meta({ description: 'Paid with a gift card or credit note (D-158).' }),
    address: z
      .object({
        name: z.string(),
        phone: z.string(),
        line1: z.string(),
        line2: z.string().nullable(),
        landmark: z.string().nullable(),
        city: z.string(),
        state: z.string(),
        pincode: z.string(),
      })
      .nullable(),
    items: z.array(
      z.object({
        id: z.string(),
        skuId: z.string(),
        productName: z.string(),
        skuTitle: z.string(),
        isKit: z.boolean(),
        components: z.array(z.object({ title: z.string(), quantity: int, selected: z.boolean() })),
        quantity: int,
        unitPricePaise: int,
        mrpPaise: int,
        offerDiscountPaise: int,
        couponDiscountPaise: int,
        lineTotalPaise: int,
      }),
    ),
    shipmentDetails: z.array(
      z.object({
        id: z.string(),
        shipmentNo: z.string(),
        mode: serviceMode,
        status: shipmentStatus,
        location: z.object({
          name: z.string(),
          schoolName: z.string().nullable(),
          address: z.string(),
          phone: z.string().nullable(),
        }),
        etaMinDate: z.string().nullable(),
        etaMaxDate: z.string().nullable(),
        pickupWindow: z.object({ readyDate: z.string(), collectBy: z.string() }).nullable(),
        pickupCode: z.string().nullable(),
        pickupHint: z.string().nullable(),
        /** Pay at store: what this part still owes (D-156); 0 otherwise. */
        duePaise: z.number().int(),
        invoiceNo: z.string().nullable(),
        items: z.array(z.object({ orderItemId: z.string(), quantity: int })),
        events: z.array(
          z.object({ status: shipmentStatus, at: z.string(), note: z.string().nullable() }),
        ),
        deliveryOtp: z.string().nullable(),
        rescheduledFor: z.string().nullable(),
        canCancel: z.boolean(),
        courier: z
          .object({
            awb: z.string(),
            courierName: z.string().nullable(),
            trackingUrl: z.string().nullable(),
          })
          .nullable(),
        tracking: z.array(
          z.object({ at: z.string(), status: z.string(), location: z.string().nullable() }),
        ),
      }),
    ),
    canCancel: z.boolean(),
    returnable: z.array(
      z.object({
        orderItemId: z.string(),
        max: int,
        reasons: z.array(z.string()),
        until: z.string(),
      }),
    ),
    returns: z.array(
      z.object({
        id: z.string(),
        returnNo: z.string(),
        source: z.enum(['customer', 'open_box', 'cancellation', 'pickup_expiry', 'rto']),
        status: z.enum(['requested', 'approved', 'rejected', 'picked_up', 'received', 'refunded']),
        refundPaise: int,
        note: z.string().nullable(),
        createdAt: z.string(),
        items: z.array(z.object({ orderItemId: z.string(), quantity: int })),
      }),
    ),
    refunds: z.array(
      z.object({
        amountPaise: int,
        status: z.enum(['pending', 'processing', 'processed', 'failed']),
        method: z.string(),
        createdAt: z.string(),
      }),
    ),
  })
  .meta({ id: 'OrderDetail' });

export const orderDetailResponseSchema = z
  .object({ order: orderDetailSchema })
  .meta({ id: 'OrderDetailResponse' });

export const orderCancelRequestSchema = z
  .object({ reason: z.string().trim().min(3).max(300) })
  .meta({ id: 'OrderCancelRequest' });

export const returnReasonSchema = z.enum([
  'damaged',
  'wrong_item',
  'missing_parts',
  'size_or_fit',
  'unwanted',
]);

export const returnRequestSchema = z
  .object({
    lines: z
      .array(
        z.object({
          orderItemId: z.uuid(),
          quantity: z.number().int().min(1).max(99),
          reason: returnReasonSchema,
        }),
      )
      .min(1)
      .max(50),
    note: z.string().trim().max(500).nullish(),
  })
  .meta({ id: 'ReturnRequest' });

export const returnRequestResponseSchema = z
  .object({ returnIds: z.array(z.string()) })
  .meta({ id: 'ReturnRequestResponse' });

export const addressSchema = z
  .object({
    id: z.string(),
    label: z.string().nullable(),
    name: z.string(),
    phone: z.string(),
    line1: z.string(),
    line2: z.string().nullable(),
    landmark: z.string().nullable(),
    city: z.string(),
    state: z.string(),
    pincode: z.string(),
    isDefault: z.boolean(),
    /** Saved map pin (D-203), if the customer shared their location. */
    lat: z.number().nullable(),
    lng: z.number().nullable(),
  })
  .meta({ id: 'Address' });

export const addressListResponseSchema = z
  .object({ addresses: z.array(addressSchema) })
  .meta({ id: 'AddressList' });

// ---------------------------------------------------------------- store pages (D-188)

const dayEnum = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
export const publicStoreSchema = z
  .object({
    slug: z.string(),
    code: z.string(),
    name: z.string(),
    addressLine: z.string(),
    city: z.string(),
    state: z.string(),
    pincode: z.string(),
    phone: z.string().nullable(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
    hours: z.array(z.object({ day: dayEnum, ranges: z.array(z.tuple([z.string(), z.string()])) })),
    schools: z.array(z.object({ name: z.string(), slug: z.string() })),
  })
  .meta({ id: 'PublicStore' });

export const openStateSchema = z
  .object({
    open: z.boolean(),
    today: z.array(z.tuple([z.string(), z.string()])),
    until: z.string().nullable(),
    nextDay: dayEnum.nullable(),
  })
  .meta({ id: 'OpenState' });

export const storePageSchema = z
  .object({
    store: publicStoreSchema,
    open: openStateSchema,
    queueWaiting: z.number().int(),
    inStock: z.array(productCardSchema.extend({ imageUrl: z.string().nullable() })),
  })
  .meta({ id: 'StorePage' });
