import { type Executor, schema, sql } from '@gk/db';
import { isUpiVpa, upiPayUri } from '@gk/payments';
import { invalid } from '../errors';
import { isBool, isNonNegativeInt, isPositiveInt, readSetting } from '../settings';
import { type AdminContext, adminTx } from './tx';

/**
 * Shop-wide switches admins change from Admin → Settings: payment options at checkout and the
 * loyalty programme (D-131, D-134). Each value is one `settings` row; every save is audited.
 */
export interface ShopSettings {
  codEnabled: boolean;
  codMaxOrderPaise: number;
  payAtStoreEnabled: boolean;
  payAtStoreMaxPaise: number;
  pickupExpiryDays: number;
  /** Pack ahead (D-170): days a packed bag waits after the family is told. */
  preorderHoldDays: number;
  sizeStepMonths: number;
  /** Shop UPI id for the pickup-desk QR (D-155); '' = no QR. */
  upiVpa: string;
  upiPayeeName: string;
  loyaltyEnabled: boolean;
  loyaltyEarnBp: number;
  loyaltyPointPaise: number;
  loyaltyMinRedeem: number;
  referralReferrerPoints: number;
  referralRefereePoints: number;
  /** Loyalty levels (D-190): points earned in 12 months to reach Silver / Gold, and their bonus. */
  silverPoints: number;
  goldPoints: number;
  silverBonusBp: number;
  goldBonusBp: number;
  /** Birthday treats (D-190). */
  birthdayEnabled: boolean;
  birthdayTreatPaise: number;
  birthdayMinOrderPaise: number;
  birthdayValidDays: number;
  /** Second-admin approval limits (D-193); 0 = never ask. */
  approvalOfferBp: number;
  approvalOfferFlatPaise: number;
  approvalWriteOffPaise: number;
  approvalRefundPaise: number;
}

export const isUpiVpaOrBlank = (v: unknown): v is string => v === '' || isUpiVpa(v);
const isPayeeName = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 50 && [...v].every((c) => c.charCodeAt(0) >= 32);

/** Field → settings key, default and check. */
const FIELDS = {
  codEnabled: ['cod_enabled', false, isBool],
  codMaxOrderPaise: ['cod_max_order_paise', 300_000, isNonNegativeInt],
  payAtStoreEnabled: ['pay_at_store_enabled', false, isBool],
  payAtStoreMaxPaise: ['pay_at_store_max_paise', 500_000, isNonNegativeInt],
  pickupExpiryDays: ['pickup_expiry_days', 7, isPositiveInt],
  preorderHoldDays: ['preorder_hold_days', 14, isPositiveInt],
  sizeStepMonths: ['size_step_months', 9, isPositiveInt],
  upiVpa: ['upi_vpa', '', isUpiVpaOrBlank],
  upiPayeeName: ['upi_payee_name', '', isPayeeName],
  loyaltyEnabled: ['loyalty_enabled', true, isBool],
  loyaltyEarnBp: ['loyalty_earn_bp', 100, isNonNegativeInt],
  loyaltyPointPaise: ['loyalty_point_paise', 100, isPositiveInt],
  loyaltyMinRedeem: ['loyalty_min_redeem', 100, isPositiveInt],
  referralReferrerPoints: ['referral_referrer_points', 100, isNonNegativeInt],
  referralRefereePoints: ['referral_referee_points', 50, isNonNegativeInt],
  silverPoints: ['loyalty_silver_points', 500, isPositiveInt],
  goldPoints: ['loyalty_gold_points', 1500, isPositiveInt],
  silverBonusBp: ['loyalty_silver_bonus_bp', 2500, isNonNegativeInt],
  goldBonusBp: ['loyalty_gold_bonus_bp', 5000, isNonNegativeInt],
  birthdayEnabled: ['birthday_enabled', true, isBool],
  birthdayTreatPaise: ['birthday_treat_paise', 10_000, isPositiveInt],
  birthdayMinOrderPaise: ['birthday_min_order_paise', 49_900, isNonNegativeInt],
  birthdayValidDays: ['birthday_valid_days', 14, isPositiveInt],
  approvalOfferBp: ['approval_offer_bp', 3_000, isNonNegativeInt],
  approvalOfferFlatPaise: ['approval_offer_flat_paise', 50_000, isNonNegativeInt],
  approvalWriteOffPaise: ['approval_write_off_paise', 500_000, isNonNegativeInt],
  approvalRefundPaise: ['approval_refund_paise', 500_000, isNonNegativeInt],
} as const satisfies Record<
  keyof ShopSettings,
  readonly [string, boolean | number | string, (v: unknown) => boolean]
>;

const KEYS = Object.keys(FIELDS) as (keyof ShopSettings)[];

export async function getShopSettings(ctx: AdminContext): Promise<ShopSettings> {
  const values = await Promise.all(
    KEYS.map((k) => {
      const [key, fallback, valid] = FIELDS[k];
      return readSetting(ctx.db, key, fallback as unknown, valid as (v: unknown) => v is unknown);
    }),
  );
  return Object.fromEntries(KEYS.map((k, i) => [k, values[i]])) as unknown as ShopSettings;
}

const LIMITS: Partial<Record<keyof ShopSettings, number>> = {
  codMaxOrderPaise: 10_000_000,
  payAtStoreMaxPaise: 10_000_000,
  pickupExpiryDays: 30,
  preorderHoldDays: 60,
  sizeStepMonths: 24,
  loyaltyEarnBp: 2_000,
  loyaltyPointPaise: 10_000,
  loyaltyMinRedeem: 100_000,
  referralReferrerPoints: 100_000,
  referralRefereePoints: 100_000,
  silverPoints: 1_000_000,
  goldPoints: 1_000_000,
  silverBonusBp: 20_000,
  goldBonusBp: 20_000,
  birthdayTreatPaise: 1_000_000,
  birthdayMinOrderPaise: 10_000_000,
  birthdayValidDays: 90,
  approvalOfferBp: 10_000,
  approvalOfferFlatPaise: 100_000_000,
  approvalWriteOffPaise: 100_000_000,
  approvalRefundPaise: 100_000_000,
};

export async function saveShopSettings(
  ctx: AdminContext,
  input: Partial<ShopSettings>,
): Promise<void> {
  for (const k of KEYS) {
    const v = input[k];
    if (v === undefined) continue;
    const valid = FIELDS[k][2] as (x: unknown) => boolean;
    if (!valid(v)) throw invalid(`${k} is not valid`);
    const max = LIMITS[k];
    if (max !== undefined && typeof v === 'number' && v > max) throw invalid(`${k} is too large`);
  }
  if (
    input.silverPoints !== undefined &&
    input.goldPoints !== undefined &&
    input.goldPoints <= input.silverPoints
  )
    throw invalid('Gold must need more points than Silver');
  await adminTx(ctx, 'settings.write', async (tx, audit) => {
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const k of KEYS) {
      const v = input[k];
      if (v === undefined) continue;
      const key = FIELDS[k][0];
      const [old] = await tx
        .select({ value: schema.settings.value })
        .from(schema.settings)
        .where(sql`${schema.settings.key} = ${key}`);
      if (old && JSON.stringify(old.value) === JSON.stringify(v)) continue;
      before[key] = old?.value ?? null;
      after[key] = v;
      await tx.execute(sql`
        insert into ${schema.settings} (key, value, updated_at) values (${key}, ${JSON.stringify(v)}::jsonb, now())
        on conflict (key) do update set value = excluded.value, updated_at = now()`);
    }
    if (Object.keys(after).length)
      await audit({
        action: 'settings.update',
        entityType: 'settings',
        entityId: null,
        before,
        after,
      });
  });
}

/**
 * The `upi://pay` link for money due at the pickup desk (D-155), or null when the shop has no
 * UPI id saved or nothing is due. The amount comes from the server's match, never the client.
 */
export async function pickupUpiUri(
  db: Executor,
  input: { amountPaise: number; shipmentNo: string; orderNo: string; fallbackName: string },
): Promise<string | null> {
  if (input.amountPaise <= 0) return null;
  const [vpa, name] = await Promise.all([
    readSetting(db, 'upi_vpa', '', isUpiVpaOrBlank),
    readSetting(db, 'upi_payee_name', '', isPayeeName),
  ]);
  if (!vpa) return null;
  return upiPayUri({
    vpa,
    payeeName: name || input.fallbackName,
    amountPaise: input.amountPaise,
    note: `Order ${input.orderNo}`,
    reference: input.shipmentNo,
  });
}
