import { z } from 'zod';
import { paiseSchema, uuidSchema } from './common';

/** Inventory inputs (Phase 3). Quantities are whole units; SKUs in free-form lines are SKU codes. */
const qty = z.number().int().positive().max(100_000);
const note = z.string().trim().max(500);
const skuCode = z.string().trim().min(1).max(64);

export const stockLineSchema = z.object({ skuCode, quantity: qty });
export type StockLine = z.infer<typeof stockLineSchema>;

export const receiveInputSchema = z.object({
  locationId: uuidSchema,
  supplierName: z.string().trim().min(2).max(120),
  invoiceNo: z.string().trim().max(40).nullish(),
  invoiceDate: z.iso.date().nullish(),
  notes: note.nullish(),
  lines: z
    .array(stockLineSchema.extend({ unitCostPaise: paiseSchema.max(1_000_000_000) }))
    .min(1)
    .max(500),
});
export type ReceiveInput = z.infer<typeof receiveInputSchema>;

export const adjustInputSchema = z
  .object({
    locationId: uuidSchema,
    skuId: uuidSchema,
    kind: z.enum(['adjustment', 'damage']),
    /** Change to on-hand units: positive adds, negative removes. */
    delta: z
      .number()
      .int()
      .min(-100_000)
      .max(100_000)
      .refine((n) => n !== 0, { message: 'delta_zero' }),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((v) => v.kind !== 'damage' || v.delta < 0, {
    message: 'damage_must_remove',
    path: ['delta'],
  });
export type AdjustInput = z.infer<typeof adjustInputSchema>;

export const reorderLevelInputSchema = z.object({
  locationId: uuidSchema,
  skuId: uuidSchema,
  reorderLevel: z.number().int().min(0).max(100_000),
});
export type ReorderLevelInput = z.infer<typeof reorderLevelInputSchema>;

export const transferRequestSchema = z
  .object({
    fromLocationId: uuidSchema,
    toLocationId: uuidSchema,
    notes: note.nullish(),
    lines: z.array(stockLineSchema).min(1).max(500),
  })
  .refine((v) => v.fromLocationId !== v.toLocationId, {
    message: 'same_location',
    path: ['toLocationId'],
  });
export type TransferRequestInput = z.infer<typeof transferRequestSchema>;

const transferQtyLine = z.object({
  itemId: uuidSchema,
  quantity: z.number().int().min(0).max(100_000),
  note: note.nullish(),
});
export const transferDispatchSchema = z.object({
  transferId: uuidSchema,
  lines: z.array(transferQtyLine).min(1).max(500),
});
export type TransferDispatchInput = z.infer<typeof transferDispatchSchema>;
export const transferReceiveSchema = transferDispatchSchema;
export type TransferReceiveInput = z.infer<typeof transferReceiveSchema>;

export const transferCancelSchema = z.object({
  transferId: uuidSchema,
  reason: z.string().trim().min(3).max(300),
});

export const countStartSchema = z.object({
  locationId: uuidSchema,
  categoryId: uuidSchema.nullish(),
  note: note.nullish(),
});
export type CountStartInput = z.infer<typeof countStartSchema>;

export const countRecordSchema = z.object({
  countId: uuidSchema,
  lines: z
    .array(
      z.object({
        itemId: uuidSchema,
        countedQty: z.number().int().min(0).max(100_000).nullable(),
      }),
    )
    .max(5_000),
});
export type CountRecordInput = z.infer<typeof countRecordSchema>;

export const countAddItemSchema = z.object({ countId: uuidSchema, skuCode });

export const countDecisionSchema = z.object({
  countId: uuidSchema,
  approve: z.boolean(),
  reason: note.nullish(),
});

export const kitAssemblySchema = z.object({
  locationId: uuidSchema,
  kitSkuId: uuidSchema,
  /** Positive assembles, negative disassembles. */
  quantity: z
    .number()
    .int()
    .min(-1_000)
    .max(1_000)
    .refine((n) => n !== 0, { message: 'quantity_zero' }),
});
export type KitAssemblyInput = z.infer<typeof kitAssemblySchema>;

export const movementTypes = [
  'receipt',
  'sale',
  'reservation',
  'release',
  'return',
  'adjustment',
  'transfer_out',
  'transfer_in',
  'kit_assemble',
  'kit_disassemble',
  'damage',
] as const;
export type MovementType = (typeof movementTypes)[number];
