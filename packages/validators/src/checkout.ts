import { z } from 'zod';
import { phoneSchema, pincodeSchema, uuidSchema } from './common';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const addressInputSchema = z
  .object({
    label: optionalText(40),
    name: text(100),
    phone: phoneSchema,
    line1: text(200),
    line2: optionalText(200),
    landmark: optionalText(120),
    city: text(80),
    state: text(80),
    pincode: pincodeSchema,
    isDefault: z.boolean().optional(),
    /** Map pin from the customer's device (D-203); both or neither. null clears a saved pin. */
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
  })
  .refine((a) => (a.lat == null) === (a.lng == null), {
    message: 'send both lat and lng, or neither',
    path: ['lat'],
  });
export type AddressInput = z.input<typeof addressInputSchema>;

const fulfilment = z.enum(['pickup', 'delivery']);

export const cartAddInputSchema = z.object({
  skuId: uuidSchema,
  quantity: z.number().int().min(1).max(99).default(1),
  fulfilment: fulfilment.default('delivery'),
  pickupLocationId: uuidSchema.nullable().optional(),
  deselectedComponentIds: z.array(uuidSchema).max(50).default([]),
  openBox: z.boolean().nullable().optional(),
  seenPricePaise: z.number().int().positive().nullable().optional(),
});

/** "+" / "−" on a product card: one unit more or fewer of a SKU (D-110). */
export const cartQuickInputSchema = z.object({
  skuId: uuidSchema,
  op: z.enum(['add', 'remove']).default('add'),
  /** Where the shopper is, when the app knows; else the saved location. */
  pincode: pincodeSchema.nullable().optional(),
  /** The shopper's delivery-or-pickup choice (D-118); without it the web's saved choice. */
  prefer: z.enum(['pickup', 'delivery']).optional(),
});

export const cartItemPatchSchema = z
  .object({
    quantity: z.number().int().min(1).max(99).optional(),
    fulfilment: fulfilment.optional(),
    pickupLocationId: uuidSchema.nullable().optional(),
    openBox: z.boolean().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to change' });

export const cartOptionsSchema = z.object({
  pincode: pincodeSchema.nullable().optional(),
  shipTogether: z.boolean().optional(),
  couponCode: z.string().trim().max(32).nullable().optional(),
});

/** Move the whole cart to store pickup or home delivery (D-125). */
export const cartFulfilmentInputSchema = z.object({
  to: z.enum(['pickup', 'delivery']),
  pincode: pincodeSchema.optional(),
});

export const checkoutStartSchema = z.object({
  addressId: uuidSchema.nullable().optional(),
  paymentMode: z.enum(['prepaid', 'cod', 'pay_at_store']).default('prepaid'),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  expectedTotalPaise: z.number().int().nonnegative().nullable().optional(),
  /** Gift card or credit note code (D-158); only with `prepaid`. */
  creditCode: z.string().trim().max(40).nullable().optional(),
});

/** Check a gift card / credit note balance before paying (D-158). */
export const creditCheckInputSchema = z.object({ code: z.string().trim().min(1).max(40) });

export const checkoutVerifySchema = z.object({
  providerOrderId: z.string().min(1).max(100),
  providerPaymentId: z.string().min(1).max(100),
  signature: z.string().regex(/^[0-9a-f]{64}$/i),
});
