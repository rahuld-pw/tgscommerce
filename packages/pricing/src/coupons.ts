import { percentOf } from './money';
import { type ScopeRule } from './scope';

export type CouponType = 'percent' | 'flat' | 'free_shipping';

export interface Coupon {
  id: string;
  code: string;
  type: CouponType;
  /** Basis points for percent, paise for flat, unused for free_shipping. */
  value: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  firstOrderOnly: boolean;
  stackableWithOffers: boolean;
  allowedSchoolIds: readonly string[] | null;
  allowedSegments: readonly string[] | null;
  active: boolean;
  scopes: readonly ScopeRule[];
  /** Personal coupon (points, D-131): only this user may use it. */
  ownerUserId?: string | null;
}

/** Facts about the shopper and the coupon's use, loaded by the caller (packages/core). */
export interface CouponUsage {
  /** Confirmed + live reserved redemptions by everyone (excluding this checkout). */
  totalUsed: number;
  /** Same, for this user. */
  userUsed: number;
  /** Signed in. Per-user, first-order, school and segment rules need a user. */
  signedIn: boolean;
  /** The user has no earlier paid order. */
  isFirstOrder: boolean;
  /** Schools of the user's student profiles. */
  schoolIds: readonly string[];
  /** Segments the user belongs to (DECISIONS D-048). */
  segments: readonly string[];
  /** The signed-in user, for personal coupons. */
  userId?: string | null;
}

export type CouponErrorCode =
  | 'not_found'
  | 'inactive'
  | 'not_started'
  | 'expired'
  | 'usage_limit_reached'
  | 'login_required'
  | 'per_user_limit_reached'
  | 'first_order_only'
  | 'school_not_eligible'
  | 'segment_not_eligible'
  | 'not_applicable'
  | 'min_order'
  | 'not_combinable';

export interface CouponProblem {
  code: CouponErrorCode;
  /** For min_order: the threshold. */
  minOrderPaise?: number;
  /** For not_started: when it starts. */
  startsAt?: Date;
}

const needsUser = (c: Coupon) =>
  !!c.ownerUserId ||
  c.perUserLimit !== null ||
  c.firstOrderOnly ||
  (c.allowedSchoolIds?.length ?? 0) > 0 ||
  (c.allowedSegments?.length ?? 0) > 0;

/** Checks that don't depend on the cart, in the order a customer should hear about them. */
export function couponEligibility(c: Coupon, u: CouponUsage, now: Date): CouponProblem | null {
  const t = now.getTime();
  // Someone else's personal coupon looks like an unknown code.
  if (c.ownerUserId && u.signedIn && u.userId !== c.ownerUserId) return { code: 'not_found' };
  if (!c.active) return { code: 'inactive' };
  if (t < c.startsAt.getTime()) return { code: 'not_started', startsAt: c.startsAt };
  if (c.endsAt && t >= c.endsAt.getTime()) return { code: 'expired' };
  if (c.usageLimit !== null && u.totalUsed >= c.usageLimit) return { code: 'usage_limit_reached' };
  if (needsUser(c) && !u.signedIn) return { code: 'login_required' };
  if (c.perUserLimit !== null && u.userUsed >= c.perUserLimit)
    return { code: 'per_user_limit_reached' };
  if (c.firstOrderOnly && !u.isFirstOrder) return { code: 'first_order_only' };
  if (c.allowedSchoolIds?.length && !c.allowedSchoolIds.some((s) => u.schoolIds.includes(s)))
    return { code: 'school_not_eligible' };
  if (c.allowedSegments?.length && !c.allowedSegments.some((s) => u.segments.includes(s)))
    return { code: 'segment_not_eligible' };
  return null;
}

/** Discount a percent / flat coupon gives on an eligible subtotal (free_shipping → 0 here). */
export function couponMerchandiseDiscount(c: Coupon, eligiblePaise: number): number {
  if (c.type === 'free_shipping') return 0;
  const raw = c.type === 'percent' ? percentOf(eligiblePaise, c.value) : c.value;
  const capped = c.maxDiscountPaise === null ? raw : Math.min(raw, c.maxDiscountPaise);
  return Math.min(capped, eligiblePaise);
}
