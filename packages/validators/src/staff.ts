import { z } from 'zod';
import { shipmentStatusSchema } from './api';
import { uuidSchema } from './common';

/**
 * Store mode and agent mode of the mobile app (Phase 8): request bodies and response shapes for
 * /api/v1/staff/*, /api/v1/agent/* and /api/v1/shipments/{id}/*. Every service re-checks the
 * caller's role for the shipment or location.
 */

const int = z.number().int();
const mode = z.enum(['pickup', 'own_delivery', 'courier']);

const address = z.object({
  name: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  landmark: z.string().nullable(),
  city: z.string(),
  state: z.string(),
  pincode: z.string(),
  /** Customer's map pin (D-203), when they shared one. */
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

export const staffLocationSchema = z
  .object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    type: z.enum(['central_warehouse', 'school_store']),
    city: z.string(),
    canManage: z.boolean(),
  })
  .meta({ id: 'StaffLocation' });

export const fulfilmentRowSchema = z
  .object({
    id: z.string(),
    shipmentNo: z.string(),
    orderNo: z.string(),
    orderId: z.string(),
    locationId: z.string(),
    locationName: z.string(),
    mode,
    status: shipmentStatusSchema,
    placedAt: z.string(),
    customerName: z.string(),
    customerPhone: z.string().nullable(),
    itemCount: int,
    agentId: z.string().nullable(),
    agentName: z.string().nullable(),
    etaMinDate: z.string().nullable(),
    etaMaxDate: z.string().nullable(),
    collectBy: z.string().nullable(),
    rescheduledFor: z.string().nullable(),
    deliverySlotStart: z.string().nullable(),
    deliverySlotEnd: z.string().nullable(),
    openBox: z.boolean(),
    paymentMode: z.enum(['prepaid', 'cod', 'pay_at_store', 'on_account']),
    version: int,
  })
  .meta({ id: 'FulfilmentRow' });

export const agentDropSchema = fulfilmentRowSchema
  .extend({
    address: address.nullable(),
    addressText: z.string(),
    mapUrl: z.string().nullable(),
    pinned: z.boolean(),
    collectPaise: int,
  })
  .meta({ id: 'AgentDrop' });

export const shipmentDetailSchema = fulfilmentRowSchema
  .extend({
    /** Pay at store: what this shipment still owes (D-134, D-156); 0 otherwise. */
    duePaise: int,
    address: address.nullable(),
    items: z.array(
      z.object({
        id: z.string(),
        orderItemId: z.string(),
        name: z.string(),
        skuCode: z.string(),
        quantity: int,
        heldQty: int,
        openBoxResult: z.enum(['pending', 'ok', 'rejected']),
        rejectReason: z.string().nullable(),
      }),
    ),
    events: z.array(
      z.object({
        from: shipmentStatusSchema.nullable(),
        to: shipmentStatusSchema,
        at: z.string(),
        reason: z.string().nullable(),
        actorType: z.string(),
      }),
    ),
    next: z.array(shipmentStatusSchema),
    as: z.array(z.string()),
    codeHint: z.string().nullable(),
    codeLockedUntil: z.string().nullable(),
    otpSendsLeft: int.nullable(),
    agents: z.array(z.object({ id: z.string(), name: z.string() })),
    returns: z.array(
      z.object({
        id: z.string(),
        returnNo: z.string(),
        source: z.string(),
        status: z.string(),
        refundPaise: int,
        items: z.array(
          z.object({
            returnItemId: z.string(),
            name: z.string(),
            quantity: int,
            condition: z.string().nullable(),
            reason: z.string().nullable(),
          }),
        ),
      }),
    ),
    proofs: z.array(
      z.object({
        at: z.string(),
        lat: z.number().nullable(),
        lng: z.number().nullable(),
        photoKeys: z.array(z.string()),
        otpVerified: z.boolean(),
        fallbackReason: z.string().nullable(),
      }),
    ),
    consolidation: z.array(
      z.object({
        transferId: z.string(),
        transferNo: z.string(),
        status: z.string(),
        from: z.string(),
      }),
    ),
    courier: z
      .object({
        provider: z.string(),
        awb: z.string(),
        courierName: z.string().nullable(),
        trackingUrl: z.string().nullable(),
        pickupScheduledFor: z.string().nullable(),
        ndrReason: z.string().nullable(),
        ndrAction: z.string().nullable(),
        attempts: int,
      })
      .nullable(),
    tracking: z.array(
      z.object({
        at: z.string(),
        providerStatus: z.string(),
        mapped: shipmentStatusSchema.nullable(),
        location: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'ShipmentDetail' });

export const pickupMatchSchema = z
  .object({
    shipmentId: z.string(),
    shipmentNo: z.string(),
    orderNo: z.string(),
    customerName: z.string().nullable(),
    customerPhone: z.string().nullable(),
    customerEmail: z.string().nullable(),
    items: z.array(
      z.object({ name: z.string(), quantity: int, personalisation: z.string().nullable() }),
    ),
    /** Pay at store (D-134): amount to collect before handover; 0 when nothing is due. */
    collectPaise: int,
    /** `upi://pay` link for that amount when the shop has a UPI id (D-155); show it as a QR. */
    upiUri: z.string().nullable(),
  })
  .meta({ id: 'PickupMatch' });

/** A wrong code is a 200 with `ok: false` (the attempt is logged; a lock may follow). */
export const codeCheckSchema = z
  .object({
    ok: z.boolean(),
    match: pickupMatchSchema.nullable(),
    message: z.string().nullable(),
    attemptsLeft: int.nullable(),
    lockedUntil: z.string().nullable(),
  })
  .meta({ id: 'CodeCheck' });

export const stockRowSchema = z
  .object({
    skuId: z.string(),
    skuCode: z.string(),
    title: z.string(),
    productName: z.string(),
    isKit: z.boolean(),
    onHand: int,
    reserved: int,
    available: int,
    inTransitIn: int,
    reorderLevel: int,
    low: z.boolean(),
  })
  .meta({ id: 'StockRow' });

export const countRowSchema = z
  .object({
    id: z.string(),
    status: z.enum(['draft', 'submitted', 'approved', 'rejected']),
    scopeNote: z.string().nullable(),
    countedByName: z.string().nullable(),
    approvedByName: z.string().nullable(),
    items: int,
    counted: int,
    variances: int,
    createdAt: z.string(),
    submittedAt: z.string().nullable(),
    approvedAt: z.string().nullable(),
  })
  .meta({ id: 'CountRow' });

export const countDetailSchema = z
  .object({
    count: countRowSchema,
    items: z.array(
      z.object({
        id: z.string(),
        skuId: z.string(),
        skuCode: z.string(),
        title: z.string(),
        productName: z.string(),
        systemQty: int,
        countedQty: int.nullable(),
        variance: int.nullable(),
      }),
    ),
    can: z.object({ edit: z.boolean(), decide: z.boolean() }),
  })
  .meta({ id: 'CountDetail' });

// ---------------------------------------------------------------- requests

export const shipmentActionSchema = z.object({
  action: z.enum(['start_packing', 'mark_packed', 'assign_agent', 'dispatch', 'handed_to_courier']),
  version: int.nullish(),
  /** assign_agent only; null unassigns. */
  agentId: uuidSchema.nullish(),
});

export const pickupVerifyRequestSchema = z.object({
  code: z.string().trim().min(4).max(120),
  /** Shipment or order number (from a QR scan or the list); optional. */
  ref: z.string().trim().max(40).nullish(),
});

export const handoverRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
  /** Pay at store (D-134): how the amount due was collected. */
  payment: z
    .object({
      method: z.enum(['cash', 'upi']),
      reference: z.string().trim().max(40).nullable().optional(),
    })
    .optional(),
});

export const staffQueueQuerySchema = z.object({
  status: z.string().max(30).optional(),
  q: z.string().trim().max(60).optional(),
});

export const stockQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  low: z.enum(['1', 'true']).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
});

export const countStartRequestSchema = z.object({
  categoryId: uuidSchema.nullish(),
  note: z.string().trim().max(500).nullish(),
});

export const countLinesRequestSchema = z.object({
  lines: z
    .array(
      z.object({ itemId: uuidSchema, countedQty: z.number().int().min(0).max(100_000).nullable() }),
    )
    .max(5_000),
});

/** Multipart fields of POST /shipments/{id}/deliver (photos as repeated `photos` files). */
export const deliverFieldsSchema = z.object({
  /** The 6-digit code, or the scanned delivery QR text `GKDELIVER:<shipmentNo>:<code>` (D-126). */
  otp: z
    .string()
    .trim()
    .regex(/^(\d{6}|GKDELIVER:[A-Z0-9/-]{1,60}:\d{6})$/i),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

/** Multipart fields of POST /shipments/{id}/fail. */
export const failFieldsSchema = z.object({
  reason: z.string().trim().min(2).max(200),
  detail: z.string().trim().max(500).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

/**
 * Multipart `results` field of POST /shipments/{id}/open-box (JSON); a rejected item's photo is
 * the file field `photo.<shipmentItemId>`.
 */
export const openBoxResultsSchema = z
  .array(
    z.object({
      shipmentItemId: uuidSchema,
      ok: z.boolean(),
      reason: z.string().trim().max(300).nullish(),
    }),
  )
  .min(1)
  .max(100);

export const deliveryOutcomeSchema = z
  .object({
    ok: z.boolean(),
    status: shipmentStatusSchema.nullable(),
    refundPaise: int,
    message: z.string().nullable(),
    attemptsLeft: int.nullable(),
    lockedUntil: z.string().nullable(),
  })
  .meta({ id: 'DeliveryOutcome' });

export const pushTokenRequestSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,200}\]$/),
  platform: z.enum(['ios', 'android']),
});

/** A browser's PushSubscription (Web Push, D-107), as `subscription.toJSON()` gives it. */
export const webPushSubscriptionSchema = z.object({
  endpoint: z.url().startsWith('https://').max(1000),
  keys: z.object({
    p256dh: z
      .string()
      .regex(/^[A-Za-z0-9_-]+=*$/)
      .max(200),
    auth: z
      .string()
      .regex(/^[A-Za-z0-9_-]+=*$/)
      .max(100),
  }),
});
export type WebPushSubscriptionInput = z.infer<typeof webPushSubscriptionSchema>;

export const handoffRequestSchema = z.object({ next: z.string().max(80) });

/** The customer's notification choices (SMS order updates are always on, D-092). */
export const notificationPreferencesSchema = z
  .object({
    sms: z.literal(true),
    whatsapp: z.boolean(),
    email: z.boolean(),
    push: z.boolean(),
    marketing: z.boolean(),
    hasEmail: z.boolean(),
  })
  .meta({ id: 'NotificationPreferences' });

export const preferencesPatchSchema = z
  .object({
    whatsapp: z.boolean().optional(),
    email: z.boolean().optional(),
    push: z.boolean().optional(),
    marketing: z.boolean().optional(),
  })
  .strict();

/** Payment link for a pay-at-store pickup (D-156). */
export const paymentLinkRequestSchema = z.object({ send: z.boolean().optional() });
export const paymentLinkSchema = z
  .object({
    url: z.string(),
    amountPaise: int,
    expiresAt: z.string(),
  })
  .meta({ id: 'PaymentLink' });

// ---------------------------------------------------------------- live tracking (D-205)

/** The delivery person's position, sent every ~20 s while a drop is out for delivery. */
export const positionInputSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    /** GPS accuracy radius in metres, if the device reports it. */
    accuracyM: z.number().min(0).max(100_000).transform(Math.round).nullish(),
    /** When the device took the fix; the server never stores a time in the future. */
    recordedAt: z.coerce.date().nullish(),
  })
  .meta({ id: 'PositionInput' });
export type PositionInput = z.input<typeof positionInputSchema>;

export const positionResultSchema = z
  .object({ ok: z.literal(true), saved: z.boolean() })
  .meta({ id: 'PositionResult' });

const livePoint = z.object({ lat: z.number(), lng: z.number() });
export const liveTrackingSchema = z
  .object({
    active: z.boolean(),
    position: livePoint
      .extend({ accuracyM: z.number().int().nullable(), updatedAt: z.string() })
      .nullable(),
    destination: livePoint.nullable(),
    store: livePoint.extend({ name: z.string() }).nullable(),
    distanceKm: z.number().nullable(),
    etaMinutes: z.number().int().nullable(),
    agentFirstName: z.string().nullable(),
  })
  .meta({ id: 'LiveTracking' });
