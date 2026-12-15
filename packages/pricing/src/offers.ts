import { addIstDays, fromIst } from './time';
import { percentOf } from './money';
import { type LineTargets, type ScopeRule, matchesScopes } from './scope';

export type DiscountType = 'percent' | 'flat';
export type OfferResolution = 'best_single' | 'combine';

export interface OfferTier {
  id: string;
  /** `[startsAt, endsAt)` — half-open; endsAt null = open-ended. */
  startsAt: Date;
  endsAt: Date | null;
  discountType: DiscountType;
  /** Basis points for percent, paise per unit for flat. */
  value: number;
  /** Most this tier takes off one order (across all its lines); null = no cap. */
  maxDiscountPaise: number | null;
  label: string | null;
}

export interface OfferCampaign {
  id: string;
  name: string;
  priority: number;
  stackableWithCoupons: boolean;
  combinable: boolean;
  tiers: readonly OfferTier[];
  scopes: readonly ScopeRule[];
}

export interface AppliedOffer {
  campaignId: string;
  campaignName: string;
  tierId: string;
  label: string | null;
  endsAt: Date | null;
  stackableWithCoupons: boolean;
  discountPaise: number;
}

/** The tier live at `now` (startsAt ≤ now < endsAt). */
export function activeTier(campaign: OfferCampaign, now: Date): OfferTier | null {
  const t = now.getTime();
  return (
    campaign.tiers.find(
      (x) => x.startsAt.getTime() <= t && (x.endsAt === null || t < x.endsAt.getTime()),
    ) ?? null
  );
}

/** Discount of one tier on `quantity` units of `unitPricePaise` (no order cap applied). */
export function tierDiscount(tier: OfferTier, grossPaise: number, quantity: number): number {
  const raw =
    tier.discountType === 'percent' ? percentOf(grossPaise, tier.value) : tier.value * quantity;
  return Math.min(grossPaise, raw);
}

const byPriority = (a: OfferCampaign, b: OfferCampaign) =>
  b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Offers for one line (before order-level caps).
 * - best_single (default): the single offer that takes the most off (capped per offer); ties →
 *   higher priority, then id.
 * - combine: when every matched offer is `combinable`, all apply one after another in priority
 *   order, each on what is left; otherwise falls back to best_single (DECISIONS D-011).
 */
export function lineOffers(
  campaigns: readonly OfferCampaign[],
  targets: LineTargets,
  grossPaise: number,
  quantity: number,
  now: Date,
  resolution: OfferResolution,
): AppliedOffer[] {
  if (grossPaise === 0) return [];
  const matched: { c: OfferCampaign; tier: OfferTier }[] = [];
  for (const c of [...campaigns].sort(byPriority)) {
    const tier = activeTier(c, now);
    if (tier && matchesScopes(c.scopes, targets)) matched.push({ c, tier });
  }
  if (matched.length === 0) return [];
  const applied = (c: OfferCampaign, tier: OfferTier, d: number): AppliedOffer => ({
    campaignId: c.id,
    campaignName: c.name,
    tierId: tier.id,
    label: tier.label,
    endsAt: tier.endsAt,
    stackableWithCoupons: c.stackableWithCoupons,
    discountPaise: d,
  });
  const capped = (tier: OfferTier, d: number) =>
    tier.maxDiscountPaise === null ? d : Math.min(d, tier.maxDiscountPaise);

  if (resolution === 'combine' && matched.length > 1 && matched.every((m) => m.c.combinable)) {
    let left = grossPaise;
    const out: AppliedOffer[] = [];
    for (const { c, tier } of matched) {
      const d = capped(tier, tierDiscount(tier, left, quantity));
      if (d > 0) out.push(applied(c, tier, d));
      left -= d;
      if (left === 0) break;
    }
    return out;
  }
  let best: AppliedOffer | null = null;
  for (const { c, tier } of matched) {
    const d = capped(tier, tierDiscount(tier, grossPaise, quantity));
    if (d > 0 && (!best || d > best.discountPaise)) best = applied(c, tier, d);
  }
  return best ? [best] : [];
}

// ---------- Admin helpers ----------

export interface TierProblem {
  index: number;
  code: 'ends_before_start' | 'overlaps' | 'percent_range' | 'value_not_positive' | 'cap_negative';
  otherIndex?: number;
}

/** Validate a tier list (the DB also enforces non-overlap with an exclusion constraint). */
export function validateTiers(
  tiers: readonly Pick<
    OfferTier,
    'startsAt' | 'endsAt' | 'discountType' | 'value' | 'maxDiscountPaise'
  >[],
): TierProblem[] {
  const problems: TierProblem[] = [];
  tiers.forEach((t, i) => {
    if (t.endsAt && t.endsAt.getTime() <= t.startsAt.getTime())
      problems.push({ index: i, code: 'ends_before_start' });
    if (!Number.isInteger(t.value) || t.value <= 0)
      problems.push({ index: i, code: 'value_not_positive' });
    else if (t.discountType === 'percent' && t.value > 10_000)
      problems.push({ index: i, code: 'percent_range' });
    if (
      t.maxDiscountPaise !== null &&
      (!Number.isInteger(t.maxDiscountPaise) || t.maxDiscountPaise < 0)
    )
      problems.push({ index: i, code: 'cap_negative' });
  });
  const end = (t: { endsAt: Date | null }) => t.endsAt?.getTime() ?? Infinity;
  for (let i = 0; i < tiers.length; i++)
    for (let j = i + 1; j < tiers.length; j++) {
      const a = tiers[i]!;
      const b = tiers[j]!;
      if (a.startsAt.getTime() < end(b) && b.startsAt.getTime() < end(a))
        problems.push({ index: j, code: 'overlaps', otherIndex: i });
    }
  return problems;
}

export interface CalendarDay {
  /** IST date. */
  date: string;
  /** Tier live at the start of the day (00:00 IST). */
  tierId: string | null;
  /** A tier starts or ends during the day (after 00:00 IST). */
  changes: boolean;
}

/** Day-by-day view of a campaign's tiers for the admin calendar preview. */
export function campaignCalendar(
  tiers: readonly Pick<OfferTier, 'id' | 'startsAt' | 'endsAt'>[],
  fromIstDate: string,
  days: number,
): CalendarDay[] {
  const out: CalendarDay[] = [];
  for (let k = 0; k < days; k++) {
    const date = addIstDays(fromIstDate, k);
    const start = fromIst(date).getTime();
    const next = start + 86_400_000;
    const at = tiers.find(
      (t) => t.startsAt.getTime() <= start && (t.endsAt === null || start < t.endsAt.getTime()),
    );
    const changes = tiers.some((t) =>
      [t.startsAt.getTime(), t.endsAt?.getTime()].some(
        (x) => x !== undefined && x > start && x < next,
      ),
    );
    out.push({ date, tierId: at?.id ?? null, changes });
  }
  return out;
}
