import { z } from 'zod';
import { pincodeSchema, uuidSchema } from './common';
import { productCardSchema } from './api';

/** REST shapes for booklists, pre-orders, family, rewards and pickup slots (D-128 to D-135). */

const grade = z.number().int().min(-2).max(12);

export const booklistSummarySchema = z
  .object({
    id: z.string(),
    schoolId: z.string(),
    schoolName: z.string(),
    schoolSlug: z.string(),
    grade: z.number().int(),
    academicYear: z.string(),
    title: z.string(),
    status: z.enum(['draft', 'published', 'closed']),
    preorderOpen: z.boolean(),
    earlyBirdBp: z.number().int().nullable(),
    earlyBirdUntil: z.string().nullable(),
    itemCount: z.number().int(),
    openPreorders: z.number().int(),
  })
  .meta({ id: 'BooklistSummary' });

export const booklistLineSchema = z
  .object({
    skuId: z.string(),
    skuCode: z.string(),
    productName: z.string(),
    productSlug: z.string(),
    title: z.string(),
    imageKey: z.string().nullable(),
    isKit: z.boolean(),
    quantity: z.number().int(),
    optional: z.boolean(),
    note: z.string().nullable(),
    pricePaise: z.number().int(),
    mrpPaise: z.number().int(),
    offerLabel: z.string().nullable(),
    available: z.boolean().nullable(),
    pickupAvailable: z.boolean().nullable(),
    personalised: z.boolean(),
  })
  .meta({ id: 'BooklistLine' });

export const booklistDetailSchema = booklistSummarySchema
  .extend({
    notes: z.string().nullable(),
    lines: z.array(booklistLineSchema),
    requiredTotalPaise: z.number().int(),
    totalPaise: z.number().int(),
  })
  .meta({ id: 'BooklistDetail' });

export const booklistListQuerySchema = z.object({
  school: z.string().max(80).optional(),
});

export const booklistDetailQuerySchema = z.object({ pincode: pincodeSchema.optional() });

export const booklistCartInputSchema = z.object({
  /** Lines to add; empty or missing = every line. */
  skuIds: z.array(uuidSchema).max(200).optional(),
  pincode: pincodeSchema,
  prefer: z.enum(['pickup', 'delivery']).optional(),
  personalisation: z.string().max(60).nullable().optional(),
  preorderId: uuidSchema.nullable().optional(),
});

export const booklistCartResultSchema = z
  .object({
    added: z.number().int(),
    missing: z.array(z.string()),
    cartToken: z.string().nullable(),
  })
  .meta({ id: 'BooklistCartResult' });

/** Buy it again (D-154): the order's lines back in the cart; a child's name for name labels. */
export const reorderInputSchema = z.object({
  pincode: z.string().regex(/^[1-9][0-9]{5}$/),
  prefer: z.enum(['pickup', 'delivery']).optional(),
  childName: z.string().trim().max(60).nullable().optional(),
});

export const childListsSchema = z
  .object({
    childId: z.string(),
    current: z.object({ id: z.string(), title: z.string() }).nullable(),
    next: z.object({ id: z.string(), title: z.string() }).nullable(),
  })
  .meta({ id: 'ChildLists' });

export const preorderInputSchema = z.object({
  skuIds: z.array(uuidSchema).max(200).optional(),
  studentId: uuidSchema.nullable().optional(),
});

export const preorderSchema = z
  .object({
    id: z.string(),
    booklistId: z.string(),
    booklistTitle: z.string(),
    schoolName: z.string(),
    grade: z.number().int(),
    studentName: z.string().nullable(),
    status: z.enum(['open', 'notified', 'converted', 'cancelled']),
    createdAt: z.string(),
    items: z.array(z.object({ skuId: z.string(), title: z.string(), quantity: z.number().int() })),
  })
  .meta({ id: 'Preorder' });

export const childSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    schoolId: z.string().nullable(),
    schoolName: z.string().nullable(),
    schoolSlug: z.string().nullable(),
    grade: z.number().int().nullable(),
    section: z.string().nullable(),
  })
  .meta({ id: 'Child' });

export const childInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  schoolId: uuidSchema.nullable().optional(),
  grade: grade.nullable().optional(),
  section: z.string().trim().max(4).nullable().optional(),
});

export const loyaltySummarySchema = z
  .object({
    balance: z.number().int(),
    valuePaise: z.number().int(),
    settings: z.object({
      enabled: z.boolean(),
      earnBp: z.number().int(),
      pointPaise: z.number().int(),
      minRedeem: z.number().int(),
      referrerPoints: z.number().int(),
      refereePoints: z.number().int(),
    }),
    history: z.array(
      z.object({
        id: z.string(),
        points: z.number().int(),
        kind: z.string(),
        note: z.string().nullable(),
        orderNo: z.string().nullable(),
        couponCode: z.string().nullable(),
        createdAt: z.string(),
      }),
    ),
    referralCode: z.string(),
    referrals: z.object({ joined: z.number().int(), rewarded: z.number().int() }),
    coupons: z.array(
      z.object({ code: z.string(), valuePaise: z.number().int(), endsAt: z.string().nullable() }),
    ),
    /** Invite link to share in school WhatsApp groups. */
    referralUrl: z.string(),
  })
  .meta({ id: 'LoyaltySummary' });

export const redeemInputSchema = z.object({ points: z.number().int().min(1).max(10_000_000) });
export const redeemResultSchema = z
  .object({ code: z.string(), valuePaise: z.number().int() })
  .meta({ id: 'RedeemResult' });

export const slotPlanSchema = z
  .object({
    enabled: z.boolean(),
    bookedAt: z.string().nullable(),
    slots: z.array(
      z.object({
        startsAt: z.string(),
        endsAt: z.string(),
        date: z.string(),
        time: z.string(),
        remaining: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'SlotPlan' });

/** Pickup desk queue token (D-164). */
export const queueTokenSchema = z
  .object({
    id: z.string(),
    tokenNo: z.number().int(),
    status: z.enum(['waiting', 'called', 'served', 'skipped']),
    counter: z.string().nullable(),
    ahead: z.number().int(),
    nowServing: z.number().int().nullable(),
  })
  .meta({ id: 'QueueToken' });

/** Uniform size exchanges (D-167). */
export const exchangeSizeSchema = z
  .object({
    skuId: z.string(),
    label: z.string(),
    pricePaise: z.number().int(),
    diffPerUnitPaise: z.number().int(),
    free: z.record(z.string(), z.number().int()),
  })
  .meta({ id: 'ExchangeSize' });
export const exchangeViewSchema = z
  .object({
    id: z.string(),
    exchangeNo: z.string(),
    orderNo: z.string(),
    status: z.enum(['requested', 'completed', 'cancelled', 'expired']),
    source: z.enum(['customer', 'desk']),
    orderItemId: z.string(),
    productName: z.string(),
    fromLabel: z.string(),
    toLabel: z.string(),
    quantity: z.number().int(),
    differencePaise: z.number().int(),
    storeId: z.string(),
    storeName: z.string(),
    holdUntil: z.string().nullable(),
    completedAt: z.string().nullable(),
    condition: z.enum(['resellable', 'damaged']).nullable(),
    collectMethod: z.string().nullable(),
    customerName: z.string().nullable(),
    creditCode: z.string().nullable(),
  })
  .meta({ id: 'SizeExchange' });
export const exchangePlanSchema = z
  .object({
    items: z.array(
      z.object({
        orderItemId: z.string(),
        productName: z.string(),
        fromSkuId: z.string(),
        fromLabel: z.string(),
        maxQty: z.number().int(),
        until: z.string(),
        sizes: z.array(exchangeSizeSchema),
      }),
    ),
    stores: z.array(z.object({ id: z.string(), name: z.string(), address: z.string() })),
    exchanges: z.array(exchangeViewSchema),
  })
  .meta({ id: 'ExchangePlan' });
export const exchangeRequestSchema = z
  .object({
    orderItemId: z.uuid(),
    toSkuId: z.uuid(),
    quantity: z.coerce.number().int().min(1).max(20),
    locationId: z.uuid(),
    reason: z.string().trim().max(200).nullish(),
  })
  .meta({ id: 'ExchangeRequest' });
export const exchangeRequestResultSchema = z
  .object({ id: z.string(), exchangeNo: z.string(), holdUntil: z.string() })
  .meta({ id: 'ExchangeRequestResult' });

/** Size guide from past orders (D-172). */
export const sizeSuggestionSchema = z
  .object({
    skuId: z.string(),
    size: z.string(),
    fromSize: z.string(),
    fromProduct: z.string(),
    sameProduct: z.boolean(),
    boughtOn: z.string(),
    stepUp: z.boolean(),
  })
  .meta({ id: 'SizeSuggestion' });

/** Share a class list on WhatsApp (D-169). */
export const booklistShareSchema = z
  .object({ code: z.string(), url: z.string(), text: z.string() })
  .meta({ id: 'BooklistShare' });

/** "Notify me when it's back" (D-168). */
export const stockAlertSchema = z
  .object({
    id: z.string(),
    skuId: z.string(),
    skuCode: z.string(),
    productName: z.string(),
    skuTitle: z.string(),
    slug: z.string(),
    pincode: z.string(),
    status: z.enum(['waiting', 'notified', 'cancelled', 'expired']),
    createdAt: z.string(),
    notifiedAt: z.string().nullable(),
  })
  .meta({ id: 'StockAlert' });
export const stockAlertInputSchema = z
  .object({ skuId: z.uuid(), pincode: z.string().regex(/^[1-9]\d{5}$/) })
  .meta({ id: 'StockAlertInput' });

export const slotBookInputSchema = z.object({ startsAt: z.iso.datetime({ offset: true }) });

export const paymentOptionsSchema = z
  .object({
    cod: z.object({ enabled: z.boolean(), maxPaise: z.number().int() }),
    payAtStore: z.object({ enabled: z.boolean(), maxPaise: z.number().int() }),
  })
  .meta({ id: 'PaymentOptions' });

/** Home-page marketing for the app (D-108, D-139): the same slides and promoted products as the web. */
export const homeSlideSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    subtitle: z.string().nullable(),
    badge: z.string().nullable(),
    ctaLabel: z.string().nullable(),
    link: z.string(),
    imageKey: z.string().nullable(),
    theme: z.enum(['brand', 'accent', 'sky', 'emerald', 'rose', 'ink']),
    offer: z.object({ label: z.string(), endsAt: z.string().nullable() }).nullable(),
    product: productCardSchema.nullable(),
  })
  .meta({ id: 'HomeSlide' });

export const homeMarketingSchema = z
  .object({
    slides: z.array(homeSlideSchema),
    promoted: z.array(productCardSchema.extend({ sponsor: z.string().nullable() })),
  })
  .meta({ id: 'HomeMarketing' });

export const homeQuerySchema = z.object({ pincode: pincodeSchema.optional() });

/** Help requests on orders (D-174). */
export const HELP_TOPIC_KEYS = [
  'missing_item',
  'wrong_item',
  'damaged',
  'late',
  'payment',
  'other',
] as const;
export const helpMessageSchema = z
  .object({
    id: z.string(),
    fromStaff: z.boolean(),
    author: z.string(),
    body: z.string(),
    createdAt: z.string(),
  })
  .meta({ id: 'HelpMessage' });
export const helpThreadSchema = z
  .object({
    id: z.string(),
    requestNo: z.string(),
    orderNo: z.string(),
    topic: z.enum(HELP_TOPIC_KEYS),
    status: z.enum(['open', 'answered', 'resolved']),
    shipmentNo: z.string().nullable(),
    storeName: z.string(),
    createdAt: z.string(),
    lastMessageAt: z.string(),
    messages: z.array(helpMessageSchema),
  })
  .meta({ id: 'HelpThread' });
export const helpOpenSchema = z
  .object({
    topic: z.enum(HELP_TOPIC_KEYS),
    shipmentId: z.uuid().nullish(),
    message: z.string().trim().min(1).max(2000),
  })
  .meta({ id: 'HelpOpen' });
export const helpReplySchema = z
  .object({ message: z.string().trim().min(1).max(2000) })
  .meta({ id: 'HelpReply' });
