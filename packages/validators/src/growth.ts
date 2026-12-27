import { z } from 'zod';
import { gradeSchema, pincodeSchema, uuidSchema } from './common';
import { productCardSchema } from './api';

/** REST shapes for booklists, pre-orders, family, rewards and pickup slots (D-128 to D-135). */

const grade = gradeSchema;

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
    /** YYYY-MM-DD, for the birthday treat (D-190). */
    birthDate: z.string().nullable(),
  })
  .meta({ id: 'Child' });

export const childInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  schoolId: uuidSchema.nullable().optional(),
  grade: grade.nullable().optional(),
  section: z.string().trim().max(4).nullable().optional(),
  birthDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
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
    /** Silver / Gold (D-190). */
    level: z.object({
      level: z.enum(['member', 'silver', 'gold']),
      earned12m: z.number().int(),
      bonusBp: z.number().int(),
      next: z
        .object({ level: z.enum(['silver', 'gold']), pointsToGo: z.number().int() })
        .nullable(),
      settings: z.object({
        silverPoints: z.number().int(),
        goldPoints: z.number().int(),
        silverBonusBp: z.number().int(),
        goldBonusBp: z.number().int(),
      }),
    }),
    birthdayTreats: z.array(
      z.object({
        childName: z.string(),
        year: z.number().int(),
        code: z.string().nullable(),
        valuePaise: z.number().int(),
        endsAt: z.string().nullable(),
        used: z.boolean(),
      }),
    ),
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

// ---------------------------------------------------------------- deals and prizes (D-187)

export const prizeSchema = z.object({
  label: z.string().trim().min(1).max(40),
  kind: z.enum(['flat', 'percent', 'none']),
  /** Paise for flat, basis points for percent, 0 for none. */
  value: z.number().int().min(0).max(10_000_000),
  weight: z.number().int().min(1).max(1000),
});
export type Prize = z.infer<typeof prizeSchema>;

export const funSettingsSchema = z
  .object({
    dealProductId: uuidSchema.nullable(),
    scratchEnabled: z.boolean(),
    spinEnabled: z.boolean(),
    prizes: z.array(prizeSchema).min(2).max(8),
    minOrderPaise: z.number().int().min(0).max(10_000_000),
    validDays: z.number().int().min(1).max(365),
    percentCapPaise: z.number().int().min(100).max(10_000_000),
  })
  .refine((s) => s.prizes.every((p) => p.kind !== 'percent' || (p.value > 0 && p.value <= 5000)), {
    message: 'percent prizes are 0.01%–50%',
  })
  .refine((s) => s.prizes.every((p) => p.kind !== 'flat' || p.value > 0), {
    message: 'flat prizes need an amount',
  });
export type FunSettings = z.infer<typeof funSettingsSchema>;

export const DEFAULT_FUN_SETTINGS: FunSettings = {
  dealProductId: null,
  scratchEnabled: false,
  spinEnabled: false,
  prizes: [
    { label: '₹25 off', kind: 'flat', value: 2500, weight: 40 },
    { label: '₹50 off', kind: 'flat', value: 5000, weight: 25 },
    { label: '5% off', kind: 'percent', value: 500, weight: 20 },
    { label: '₹100 off', kind: 'flat', value: 10000, weight: 5 },
    { label: 'Try again', kind: 'none', value: 0, weight: 10 },
  ],
  minOrderPaise: 49900,
  validDays: 30,
  percentCapPaise: 20000,
};

/** "₹50 off | flat | 50 | 30" lines (admin form) → prizes; null when a line is malformed. */
export function parsePrizeLines(text: string): Prize[] | null {
  const out: Prize[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const [label, kind, amount, weight] = line.split('|').map((x) => x.trim());
    const k = kind?.toLowerCase();
    if (!label || (k !== 'flat' && k !== 'percent' && k !== 'none')) return null;
    const n = Number(amount ?? '0');
    const w = Number(weight ?? '1');
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(w) || w < 1) return null;
    const value = k === 'flat' ? Math.round(n * 100) : k === 'percent' ? Math.round(n * 100) : 0;
    const p = prizeSchema.safeParse({ label, kind: k, value, weight: w });
    if (!p.success) return null;
    out.push(p.data);
  }
  return out;
}
export const prizeLines = (prizes: readonly Prize[]) =>
  prizes
    .map((p) => `${p.label} | ${p.kind} | ${p.kind === 'none' ? 0 : p.value / 100} | ${p.weight}`)
    .join('\n');

export const prizeViewSchema = z
  .object({
    label: z.string(),
    kind: z.enum(['flat', 'percent', 'none']),
    value: z.number().int(),
    code: z.string().nullable(),
    endsAt: z.string().nullable(),
    minOrderPaise: z.number().int(),
  })
  .meta({ id: 'PrizeView' });

export const spinStatusSchema = z
  .object({
    enabled: z.boolean(),
    segments: z.array(z.string()),
    played: prizeViewSchema.nullable(),
  })
  .meta({ id: 'SpinStatus' });

export const spinResultSchema = z
  .object({ index: z.number().int(), prize: prizeViewSchema })
  .meta({ id: 'SpinResult' });

export const scratchStatusSchema = z
  .object({ eligible: z.boolean(), prize: prizeViewSchema.nullable() })
  .meta({ id: 'ScratchStatus' });

export const dealOfDaySchema = z
  .object({
    product: productCardSchema.extend({ imageUrl: z.string().nullable() }),
    endsAt: z.string(),
  })
  .meta({ id: 'DealOfDay' });

export const kitFinderSchema = z
  .object({
    school: z.object({ name: z.string(), slug: z.string(), city: z.string() }),
    classes: z.array(
      z.object({ grade: z.number().int(), lists: z.number().int(), kits: z.number().int() }),
    ),
    /** Set when `grade` was asked for. */
    grade: z.number().int().nullable(),
    lists: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        academicYear: z.string(),
        itemCount: z.number().int(),
      }),
    ),
    kits: z.array(productCardSchema.extend({ imageUrl: z.string().nullable() })),
  })
  .meta({ id: 'KitFinder' });

export const finderQuerySchema = z.object({
  school: z.string().trim().min(1).max(120),
  grade: z.coerce.number().int().min(-5).max(20).optional(),
  pincode: pincodeSchema.optional(),
});
